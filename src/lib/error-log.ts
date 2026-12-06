import { getSupabaseAdmin } from "@/lib/supabase/admin";

export interface ErrorLog {
  path?: string;
  message: string;
  status?: number;
  userId?: string;
  meta?: Record<string, unknown>;
  /** Erro crítico → também envia um push para os admins (com cooldown por path). */
  notifyAdmins?: boolean;
}

/** Cooldown por path: não manda push do mesmo erro mais de 1x a cada 10 min. */
const NOTIFY_COOLDOWN_MS = 10 * 60 * 1000;

/** Registro fire-and-forget de erros de API — nunca derruba o fluxo principal. */
export function logError(err: ErrorLog): void {
  void (async () => {
    try {
      const admin = getSupabaseAdmin();
      const meta = {
        ...(err.meta ?? {}),
        ...(err.userId ? { user_id: err.userId } : {}),
      };
      const { data: inserted } = await admin
        .from("error_logs")
        .insert({
          path: err.path ?? null,
          message: String(err.message ?? "").slice(0, 500),
          status: err.status ?? null,
          meta,
        })
        .select("id")
        .single();

      if (err.notifyAdmins && err.path) {
        await notifyAdminsOfError(admin, err.path, String(err.message ?? ""), meta, inserted?.id);
      }
    } catch {
      /* best-effort: se o log falhar, não interfere no fluxo */
    }
  })();
}

/**
 * Notifica os admins por push sobre um erro crítico, com cooldown de 10 min
 * por `path` (dedup via `meta->>notified` na própria tabela error_logs).
 */
async function notifyAdminsOfError(
  admin: ReturnType<typeof getSupabaseAdmin>,
  path: string,
  message: string,
  meta: Record<string, unknown>,
  rowId?: string,
): Promise<void> {
  try {
    const since = new Date(Date.now() - NOTIFY_COOLDOWN_MS).toISOString();

    // Já notificamos esse mesmo path nos últimos 10 min?
    const { data: recent } = await admin
      .from("error_logs")
      .select("id")
      .eq("path", path)
      .gte("created_at", since)
      .eq("meta->>notified", "true")
      .limit(1);

    if (recent && recent.length > 0) return;

    // Import dinâmico: evita carregar web-push em toda rota que usa logError.
    const { sendPushToAdmins } = await import("@/lib/push-send");
    await sendPushToAdmins({
      title: "🚨 Erro na Maya",
      body: `${path}: ${message.slice(0, 140)}`,
      tag: `admin-error:${path}`,
      data: { url: "/admin" },
    });

    // Marca esta linha como notificada (mesmo sem subscription de push) para o
    // cooldown valer e não re-tentar a cada erro.
    if (rowId) {
      await admin
        .from("error_logs")
        .update({ meta: { ...meta, notified: true } })
        .eq("id", rowId);
    }
  } catch {
    /* best-effort */
  }
}
