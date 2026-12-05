import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

type Admin = ReturnType<typeof getSupabaseAdmin>;

async function requireAdmin(): Promise<{ ok: boolean; status: number; admin: Admin | null }> {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, admin: null };

  const admin = getSupabaseAdmin();
  const { data: role } = await admin.from("user_roles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!role?.is_admin) return { ok: false, status: 403, admin: null };
  return { ok: true, status: 200, admin };
}

// Lista todos os usuários de auth (paginação do GoTrue, máx. 1000/página).
async function getAllUsers(admin: Admin) {
  const out: { id: string; email: string; created_at: string; last_sign_in_at: string | null }[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    for (const u of data.users) {
      out.push({
        id: u.id ?? "",
        email: u.email ?? "",
        created_at: u.created_at ?? "",
        last_sign_in_at: u.last_sign_in_at ?? null,
      });
    }
    if (data.users.length < 1000) break;
  }
  return out;
}

// GET /api/admin/users — lista individual de usuários (estilo CRM) com filtros.
// Filtros via query: q (email), status (subscriptions.status), onboarded,
// hasPush, hasPwa ("true"|"false"). Ordenado por último acesso desc.
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: "Acesso negado" }, { status: auth.status });
  const admin = auth.admin!;

  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  const status = sp.get("status") ?? "";
  const onboarded = sp.get("onboarded") ?? "";
  const hasPush = sp.get("hasPush") ?? "";
  const hasPwa = sp.get("hasPwa") ?? "";

  const users = await getAllUsers(admin);

  // Assinaturas: user_id → status/plano/provider
  const subscriptions = new Map<string, { status: string; plan: string; provider: string }>();
  const { data: subs } = await admin.from("subscriptions").select("user_id, status, plan, provider");
  for (const s of subs ?? []) if (s.user_id) subscriptions.set(s.user_id, { status: s.status, plan: s.plan, provider: s.provider });

  // Push: user_id → nº de assinaturas ativas
  const pushByUser = new Map<string, number>();
  const { data: pushRows } = await admin.from("push_subscriptions").select("user_id");
  for (const p of pushRows ?? []) if (p.user_id) pushByUser.set(p.user_id, (pushByUser.get(p.user_id) ?? 0) + 1);

  // Preferências: user_id → onboarding concluído + gênero/idioma (context)
  const prefsByUser = new Map<string, { onboarded: boolean; gender: string | null; language: string | null }>();
  const { data: prefs } = await admin.from("user_preferences").select("user_id, onboarding_completed, context");
  for (const p of prefs ?? []) {
    if (!p.user_id) continue;
    const ctx = (p.context || {}) as Record<string, unknown>;
    prefsByUser.set(p.user_id, {
      onboarded: p.onboarding_completed === true,
      gender: typeof ctx.gender === "string" ? ctx.gender : null,
      language: typeof ctx.language === "string" ? ctx.language : null,
    });
  }

  // PWA: user_id → plataforma (primeira ocorrência de qualquer evento de instalação)
  const pwaByUser = new Map<string, string>();
  const { data: pwaEvents } = await admin.from("app_events").select("user_id, path").in("event_name", ["pwa_installed", "pwa_standalone"]);
  for (const e of pwaEvents ?? []) if (e.user_id && !pwaByUser.has(e.user_id)) pwaByUser.set(e.user_id, e.path ?? "unknown");

  // Último acesso: maior created_at entre os pageviews
  const lastAccessByUser = new Map<string, string>();
  const { data: views } = await admin.from("app_events").select("user_id, created_at").eq("event_name", "pageview");
  for (const v of views ?? []) {
    if (!v.user_id) continue;
    const cur = lastAccessByUser.get(v.user_id);
    if (!cur || v.created_at > cur) lastAccessByUser.set(v.user_id, v.created_at);
  }

  let list = users
    .filter((u) => u.id)
    .map((u) => {
      const sub = subscriptions.get(u.id);
      const prefs = prefsByUser.get(u.id);
      const pushCount = pushByUser.get(u.id) ?? 0;
      const pwaPlatform = pwaByUser.get(u.id) ?? null;
      return {
        id: u.id,
        email: u.email,
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at,
        status: sub?.status ?? "none",
        plan: sub?.plan ?? null,
        provider: sub?.provider ?? null,
        onboarded: prefs?.onboarded ?? false,
        gender: prefs?.gender ?? null,
        language: prefs?.language ?? null,
        hasPush: pushCount > 0,
        pushCount,
        hasPwa: !!pwaPlatform,
        pwaPlatform,
        lastAccess: lastAccessByUser.get(u.id) ?? null,
      };
    });

  if (q) list = list.filter((u) => u.email.toLowerCase().includes(q));
  if (status) list = list.filter((u) => u.status === status);
  if (onboarded === "true") list = list.filter((u) => u.onboarded);
  else if (onboarded === "false") list = list.filter((u) => !u.onboarded);
  if (hasPush === "true") list = list.filter((u) => u.hasPush);
  else if (hasPush === "false") list = list.filter((u) => !u.hasPush);
  if (hasPwa === "true") list = list.filter((u) => u.hasPwa);
  else if (hasPwa === "false") list = list.filter((u) => !u.hasPwa);

  list.sort((a, b) => {
    const la = a.lastAccess ?? a.createdAt ?? "";
    const lb = b.lastAccess ?? b.createdAt ?? "";
    return lb.localeCompare(la);
  });

  return NextResponse.json(list);
}
