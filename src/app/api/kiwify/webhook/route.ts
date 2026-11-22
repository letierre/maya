import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { logError } from "@/lib/error-log";
import { sendOryenEvent } from "@/lib/oryen";
import { findUserIdByEmail, provisionAccount } from "@/lib/provision";

// POST /api/kiwify/webhook — eventos da Kiwify (checkout Brasil). Espelha o
// fluxo do /api/stripe/webhook (internacional): cria a conta + email de acesso +
// sincroniza assinatura + Oryen. Segurança: HMAC-SHA1 do corpo, `signature` na
// querystring (token = KIWIFY_WEBHOOK_SECRET).

type KiwifyPayload = Record<string, any>;

function planFor(frequency: string | null | undefined): "monthly" | "annual" {
  return frequency === "yearly" || frequency === "annual" ? "annual" : "monthly";
}

function toIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Localiza a assinatura (e o usuário) do evento: primeiro pela assinatura da
// Kiwify, senão por email (fallback p/ quando o subscription_id não vem).
async function resolveSub(
  admin: ReturnType<typeof getSupabaseAdmin>,
  payload: KiwifyPayload
): Promise<{ user_id: string; plan: string; status: string } | null> {
  const subId = payload.subscription_id ?? null;
  const rawEmail = (payload.Customer ?? {})?.email;
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : null;

  if (subId) {
    const { data } = await admin
      .from("subscriptions")
      .select("user_id, plan, status")
      .eq("kiwify_subscription_id", subId)
      .maybeSingle();
    if (data) return data;
  }
  if (email) {
    const uid = await findUserIdByEmail(admin, email);
    if (uid) {
      const { data } = await admin
        .from("subscriptions")
        .select("user_id, plan, status")
        .eq("user_id", uid)
        .maybeSingle();
      if (data) return data;
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const secret = process.env.KIWIFY_WEBHOOK_SECRET || "";
  const signature = req.nextUrl.searchParams.get("signature") || "";
  const body = await req.text();

  if (!secret || !signature) {
    return NextResponse.json({ error: "Assinatura ausente" }, { status: 401 });
  }
  const expected = crypto.createHmac("sha1", secret).update(body).digest("hex");
  const a = Buffer.from(signature.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });
  }

  let payload: KiwifyPayload;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const event = payload.webhook_event_type as string | undefined;
  if (!event) return NextResponse.json({ received: true });

  const admin = getSupabaseAdmin();

  try {
    switch (event) {
      case "order_approved": {
        const customer = payload.Customer ?? {};
        const email = (customer.email || "").trim().toLowerCase();
        if (!email) {
          console.error("kiwify order_approved sem email:", payload.order_id);
          break;
        }

        const subscription = payload.Subscription ?? {};
        const plan = planFor(subscription?.plan?.frequency);
        const subId = payload.subscription_id ?? null;
        const accessUntil = toIso(subscription?.customer_access?.access_until ?? subscription?.next_payment);
        const amountCents = payload.Commissions?.charge_amount ?? null;
        const currency = payload.Commissions?.currency ?? null;
        const name = customer.full_name || customer.first_name || null;

        const provisioned = await provisionAccount({
          email,
          name,
          loginUrl: `${req.nextUrl.origin}/login`,
        });

        await admin.from("subscriptions").upsert(
          {
            user_id: provisioned.userId,
            provider: "kiwify",
            kiwify_subscription_id: subId,
            plan,
            status: "active",
            current_period_end: accessUntil,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );

        if (provisioned.createdNewUser) {
          const tp = payload.TrackingParameters ?? {};
          sendOryenEvent("user.created", {
            external_id: provisioned.userId,
            name,
            email,
            plan,
            plan_status: "paid",
            stage: "active",
            stage_changed_at: new Date().toISOString(),
            subscription_id: subId,
            amount_cents: amountCents,
            currency,
            utm_source: tp.utm_source || null,
            utm_medium: tp.utm_medium || null,
            utm_campaign: tp.utm_campaign || null,
            utm_content: tp.utm_content || null,
            client: { ip: customer.ip || null, user_agent: null, fbc: null, fbp: null },
          });
        }
        break;
      }

      case "subscription_canceled":
      case "order_refunded":
      case "chargeback": {
        const sub = await resolveSub(admin, payload);
        if (!sub) break;
        const email = ((payload.Customer ?? {}).email || "").trim().toLowerCase() || null;

        await admin
          .from("subscriptions")
          .update({ status: "canceled", updated_at: new Date().toISOString() })
          .eq("user_id", sub.user_id);

        sendOryenEvent("subscription.canceled", {
          external_id: sub.user_id,
          email,
          subscription_id: payload.subscription_id ?? null,
          plan: sub.plan,
          plan_status: null,
          stage: "canceled",
          stage_changed_at: new Date().toISOString(),
        });
        break;
      }

      case "subscription_late": {
        const sub = await resolveSub(admin, payload);
        if (!sub || sub.status === "past_due") break;
        const email = ((payload.Customer ?? {}).email || "").trim().toLowerCase() || null;

        await admin
          .from("subscriptions")
          .update({ status: "past_due", updated_at: new Date().toISOString() })
          .eq("user_id", sub.user_id);

        sendOryenEvent("subscription.past_due", {
          external_id: sub.user_id,
          email,
          subscription_id: payload.subscription_id ?? null,
          plan: sub.plan,
          plan_status: "paid",
          stage: "past_due",
          stage_changed_at: new Date().toISOString(),
        });
        break;
      }

      case "subscription_renewed": {
        const sub = await resolveSub(admin, payload);
        if (!sub) break;
        const email = ((payload.Customer ?? {}).email || "").trim().toLowerCase() || null;
        const subscription = payload.Subscription ?? {};
        const accessUntil = toIso(subscription?.customer_access?.access_until ?? subscription?.next_payment);
        const wasPastDue = sub.status === "past_due";

        await admin
          .from("subscriptions")
          .update({ status: "active", current_period_end: accessUntil, updated_at: new Date().toISOString() })
          .eq("user_id", sub.user_id);

        // Recuperação past_due → active (espelha o fluxo Stripe).
        if (wasPastDue) {
          sendOryenEvent("subscription.activated", {
            external_id: sub.user_id,
            email,
            subscription_id: payload.subscription_id ?? null,
            plan: sub.plan,
            plan_status: "paid",
            stage: "active",
            stage_changed_at: new Date().toISOString(),
          });
        }
        break;
      }

      default:
        break;
    }
  } catch (error) {
    console.error("Kiwify webhook handler error:", error);
    logError({ path: "api/kiwify/webhook", message: String(error), status: 500 });
    return NextResponse.json({ error: "Erro ao processar webhook" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
