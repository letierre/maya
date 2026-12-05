import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

const TRIAL_DAYS = 7;

// POST /api/admin/users/[id]/trial — estende (ou inicia) o trial local de um
// usuário em +7 dias (admin only). NÃO mexe em assinatura ativa/Stripe: se o
// usuário já é assinante ativo, recusa. Ação apenas sobre o trial local
// (sem cartão), gravado em subscriptions.trial_ends_at.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data: role } = await admin.from("user_roles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!role?.is_admin) return NextResponse.json({ error: "Acesso negado" }, { status: 403 });

  const { id } = await params;

  const { data: sub } = await admin.from("subscriptions").select("user_id, status, plan, trial_ends_at").eq("user_id", id).maybeSingle();

  // Só faz sentido para quem está em trial (ou sem plano). Quem já é assinante
  // (active) ou já passou por cobrança (canceled/past_due) fica de fora.
  if (sub && sub.status !== "none" && sub.status !== "trialing") {
    return NextResponse.json({ error: "Só usuários em trial (ou sem plano) podem ter o trial estendido." }, { status: 400 });
  }

  const now = Date.now();
  const base = sub?.status === "trialing" && sub?.trial_ends_at && new Date(sub.trial_ends_at).getTime() > now
    ? new Date(sub.trial_ends_at).getTime()
    : now;
  const newEnd = new Date(base + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();

  if (sub) {
    const { error } = await admin.from("subscriptions").update({ status: "trialing", trial_ends_at: newEnd }).eq("user_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await admin.from("subscriptions").insert({ user_id: id, status: "trialing", trial_ends_at: newEnd, plan: "monthly" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, trialEndsAt: newEnd });
}
