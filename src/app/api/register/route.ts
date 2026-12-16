import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { findUserIdByEmail } from "@/lib/provision";
import { getStripe, priceIdFor, periodEndFromSubscription, type Plan } from "@/lib/stripe";
import { sendOryenEvent } from "@/lib/oryen";
import { logError } from "@/lib/error-log";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TRIAL_DAYS = 7;

// POST /api/register — cadastro com cartão + trial de 7 dias (Stripe). Cria a
// conta no Supabase, o cliente e a assinatura (trialing) na Stripe, e dispara o
// user.created (trial) na Oryen com a atribuição. O cartão é tokenizado no cliente
// (Stripe Elements) e chega aqui só como payment_method_id — nunca em texto puro.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = (body.email ?? "").trim().toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    const paymentMethodId = typeof body.payment_method_id === "string" ? body.payment_method_id : "";
    const plan: Plan = body.plan === "annual" ? "annual" : "monthly";
    const utm = (body.utm ?? {}) as Record<string, string | undefined>;

    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "invalid_email" }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "weak_password" }, { status: 400 });
    }
    if (!paymentMethodId) {
      return NextResponse.json({ error: "missing_payment_method" }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (await findUserIdByEmail(admin, email)) {
      return NextResponse.json({ error: "already_exists" }, { status: 409 });
    }

    // 1. Conta no Supabase (email já confirmado — o cliente entra direto).
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      ...(name ? { user_metadata: { name } } : {}),
    });
    if (createErr || !created.user) {
      const msg = (createErr?.message ?? "").toLowerCase();
      if (msg.includes("already") || msg.includes("registered") || msg.includes("exists")) {
        return NextResponse.json({ error: "already_exists" }, { status: 409 });
      }
      return NextResponse.json({ error: createErr?.message ?? "Erro ao criar conta" }, { status: 400 });
    }
    const userId = created.user.id;

    // 2. Stripe: cliente + assinatura com trial de 7 dias. O cartão fica guardado
    //    como método padrão p/ a cobrança automática após o trial.
    const stripe = getStripe();
    const customer = await stripe.customers.create({
      email,
      ...(name ? { name } : {}),
      metadata: { user_id: userId },
    });
    await stripe.paymentMethods.attach(paymentMethodId, { customer: customer.id });
    await stripe.customers.update(customer.id, {
      invoice_settings: { default_payment_method: paymentMethodId },
    });

    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: priceIdFor(plan) }],
      trial_period_days: TRIAL_DAYS,
      payment_settings: { save_default_payment_method: "on_subscription" },
      metadata: { user_id: userId, plan },
    });

    // 3. Sincroniza a assinatura (trialing + trial_ends_at vindos da Stripe).
    await admin.from("subscriptions").upsert(
      {
        user_id: userId,
        provider: "stripe",
        stripe_customer_id: customer.id,
        stripe_subscription_id: subscription.id,
        plan,
        status: subscription.status,
        trial_ends_at: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
        current_period_end: periodEndFromSubscription(subscription),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

    // 4. Lead na Oryen (etapa trial). A conversão trial → paid é feita pelo webhook
    //    (customer.subscription.updated) quando a Stripe cobrar após os 7 dias.
    sendOryenEvent("user.created", {
      external_id: userId,
      name: name || null,
      email,
      plan,
      plan_status: "trial",
      stage: "trial",
      stage_changed_at: new Date().toISOString(),
      subscription_id: subscription.id,
      amount_cents: null,
      currency: null,
      utm_source: utm.utm_source || null,
      utm_medium: utm.utm_medium || null,
      utm_campaign: utm.utm_campaign || null,
      utm_content: utm.utm_content || null,
      client: { ip: null, user_agent: null, fbc: null, fbp: null },
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/register error:", error);
    logError({ path: "api/register", message: String(error), status: 500 });
    return NextResponse.json({ error: "Erro ao criar conta", detail: String(error) }, { status: 500 });
  }
}
