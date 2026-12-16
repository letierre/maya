import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSubscriptionActive } from "@/lib/subscription-status";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

// Rotas de API que NÃO exigem assinatura ativa: onboarding, infra e rotas com auth própria.
// Tudo o que não está aqui fica protegido (403 se o usuário não tiver trial/assinatura ativa).
const API_ALLOW = [
  "/api/subscription",
  "/api/stripe",
  "/api/kiwify",
  "/api/register",
  "/api/preferences",
  "/api/check-ins",
  "/api/geo",
  "/api/push",
  "/api/profile",
  "/api/upload",
  "/api/media",
  "/api/admin",
  "/api/cron",
];

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Update request cookies so getUser() can read them
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          // Create fresh response with updated request
          supabaseResponse = NextResponse.next({ request });
          // Set cookies on response for the browser
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // Landing, callback de autenticação e pós-checkout sempre liberados (sem custo de rede)
  if (
    pathname === "/" ||
    pathname === "/cadastro" ||
    pathname === "/termos" ||
    pathname === "/privacidade" ||
    pathname === "/esqueci-senha" ||
    pathname === "/nova-senha" ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/checkout")
  ) {
    return supabaseResponse;
  }

  // Rotas de API públicas (webhook, checkout do quiz, cron…) nem tocam na sessão:
  // um cookie antigo de refresh derrubaria o redirect do quiz com 500.
  if (isApi && API_ALLOW.some((p) => pathname.startsWith(p))) {
    return supabaseResponse;
  }

  // getSession lê o token do cookie local (sem round-trip de rede). getUser()
  // faria refresh a cada request e, quando vários requests disparam ao mesmo
  // tempo, um rotaciona o refresh token e os outros estouram
  // `refresh_token_not_found` (500 → "app perdeu a conexão"). O access token
  // continua valendo pela vida dele (~1h); as rotas de dados validam o token
  // de novo via RLS, então não perdemos segurança aqui.
  let user: { id: string } | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    user = data.session?.user ?? null;
  } catch {
    user = null;
  }

  // ── API: gate de assinatura (defesa em profundidade) ──
  if (isApi) {
    if (!user) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }
    // Service role: `subscriptions` tem RLS ligado (sem policy), então o papel
    // authenticated (anon) não enxerga a linha — usar admin é consistente com o
    // subscription-guard e /api/subscription.
    const admin = getSupabaseAdmin();
    const { data: sub } = await admin
      .from("subscriptions")
      .select("status, trial_ends_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (!isSubscriptionActive(sub?.status ?? null, sub?.trial_ends_at ?? null)) {
      return NextResponse.json({ error: "Assinatura necessária" }, { status: 403 });
    }
    return supabaseResponse;
  }

  // ── Páginas ──

  const isAuthPage = pathname === "/login";

  // Logado tentando acessar login/cadastro → segue pro onboarding (se ainda não
  // completou) ou pro dashboard. Sem isso, quem abandonou o onboarding no meio
  // volta "logado" mas cai direto no dashboard e é preso no paywall.
  if (isAuthPage && user) {
    const admin = getSupabaseAdmin();
    const { data: prefs } = await admin
      .from("user_preferences")
      .select("onboarding_completed")
      .eq("user_id", user.id)
      .maybeSingle();
    const url = request.nextUrl.clone();
    url.pathname = prefs?.onboarding_completed ? "/dashboard" : "/onboarding";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Não logado acessando rota protegida → login, com redirect de volta
  if (!isAuthPage && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("redirect", pathname);
    return NextResponse.redirect(url);
  }

  // Página /admin: só admins. Os dados já são protegidos por rota (requireAdmin);
  // isto apenas impede que um não-admin renderize a interface de admin.
  if (pathname === "/admin" && user) {
    const admin = getSupabaseAdmin();
    const { data: role } = await admin
      .from("user_roles")
      .select("is_admin")
      .eq("user_id", user.id)
      .maybeSingle();
    if (!role?.is_admin) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}

export const config = {
  // Roda em tudo exceto estáticos. Inclui /api (gate de assinatura).
  matcher: [
    "/((?!_next|favicon.ico|.*\\..*).*)",
  ],
};
