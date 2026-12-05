import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

// GET /api/admin/users/[id] — perfil completo de um usuário (admin only).
// Agrega: conta (auth), preferências, respostas do onboarding, assinatura,
// push, PWA, uso por módulo (pageviews), chat com a Maya, memória e riscos.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data: role } = await admin.from("user_roles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!role?.is_admin) return NextResponse.json({ error: "Acesso negado" }, { status: 403 });

  const { id } = await params;

  const { data: authUser } = await admin.auth.admin.getUserById(id);
  if (!authUser?.user) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
  const au = authUser.user;

  // Preferências + rascunho do onboarding
  const { data: prefs } = await admin.from("user_preferences").select("*").eq("user_id", id).maybeSingle();

  // Respostas do questionário de onboarding (1 linha por usuário)
  const { data: onboarding } = await admin.from("onboarding_responses").select("*").eq("user_id", id).maybeSingle();

  // Assinatura
  const { data: sub } = await admin.from("subscriptions").select("*").eq("user_id", id).maybeSingle();

  // Push
  const { data: pushes } = await admin.from("push_subscriptions").select("created_at, timezone").eq("user_id", id).order("created_at", { ascending: true });

  // PWA (instalação / standalone)
  const { data: pwaRows } = await admin
    .from("app_events")
    .select("event_name, path, created_at")
    .eq("user_id", id)
    .in("event_name", ["pwa_installed", "pwa_standalone"])
    .order("created_at", { ascending: false })
    .limit(5);

  // Pageviews → último acesso + módulos usados
  const { data: views } = await admin
    .from("app_events")
    .select("module, created_at")
    .eq("user_id", id)
    .eq("event_name", "pageview")
    .order("created_at", { ascending: false })
    .limit(2000);

  let lastAccess: string | null = null;
  const moduleAgg = new Map<string, { count: number; lastAt: string }>();
  for (const v of views ?? []) {
    if (!v.module) continue;
    if (!lastAccess || v.created_at > lastAccess) lastAccess = v.created_at;
    const m = moduleAgg.get(v.module);
    if (!m) moduleAgg.set(v.module, { count: 1, lastAt: v.created_at });
    else {
      m.count++;
      if (v.created_at > m.lastAt) m.lastAt = v.created_at;
    }
  }
  const modules = [...moduleAgg.entries()]
    .map(([module, v]) => ({ module, count: v.count, lastAt: v.lastAt }))
    .sort((a, b) => b.count - a.count);

  // Chat com a Maya
  const { count: chatCount } = await admin.from("chat_messages").select("*", { count: "exact", head: true }).eq("user_id", id).then((r) => ({ count: r.count ?? 0 }));

  // Memória (defensivo — tabela pode não existir)
  let memoryCount = 0;
  try {
    const { count } = await admin.from("user_memories").select("*", { count: "exact", head: true }).eq("user_id", id);
    memoryCount = count ?? 0;
  } catch { /* sem tabela */ }

  // Sinais de risco (defensivo)
  let safetyFlags: { date: string; created_at: string }[] = [];
  try {
    const { data: flags } = await admin.from("safety_flags").select("date, created_at").eq("user_id", id).order("created_at", { ascending: false }).limit(10);
    safetyFlags = flags ?? [];
  } catch { /* sem tabela */ }

  const ctx = (prefs?.context || {}) as Record<string, unknown>;

  return NextResponse.json({
    id,
    email: au.email ?? null,
    createdAt: au.created_at ?? null,
    lastSignInAt: au.last_sign_in_at ?? null,
    prefs: {
      onboarded: prefs?.onboarding_completed === true,
      gender: typeof ctx.gender === "string" ? ctx.gender : null,
      language: typeof ctx.language === "string" ? ctx.language : null,
      draft: (prefs?.onboarding_draft || null) as Record<string, unknown> | null,
    },
    onboarding: onboarding ?? null,
    subscription: sub ?? null,
    push: {
      count: pushes?.length ?? 0,
      timezones: [...new Set((pushes ?? []).map((p) => p?.timezone).filter(Boolean))],
      firstSubscribedAt: pushes?.[0]?.created_at ?? null,
    },
    pwa: pwaRows ?? [],
    lastAccess,
    modules,
    chatCount,
    memoryCount,
    safetyFlags,
  });
}
