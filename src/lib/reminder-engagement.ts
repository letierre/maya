import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getLocalDateDaysAgo, getLocalTimeFromISO } from "@/lib/utils";
import { hourToWindow } from "@/lib/maya-persona";

/**
 * Engajamento EM LOTE para os recordatórios adaptáveis (Fase A da Maya Adaptativa).
 *
 * Espelha a semântica de `computeMayaPersona().engagement` — "o que a pessoa de
 * fato usa nos últimos 14 dias" — mas em versão batched, porque o cron de
 * lembretes roda a cada minuto e não pode disparar N consultas individuais.
 *
 * Regra (anti-spam): só recebe lembrete de uma feature quem já usa a feature.
 * "Mandar menos, mandar melhor."
 */

export interface EngagementSets {
  diary: Set<string>;
  meal: Set<string>;
  plan: Set<string>;
}

const WINDOW_DAYS = 14;

export async function computeEngagementSets(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userIds: string[],
  tz: string,
): Promise<EngagementSets> {
  const empty: EngagementSets = { diary: new Set(), meal: new Set(), plan: new Set() };
  if (userIds.length === 0) return empty;

  // Colunas DATE (data local do usuário) vs TIMESTAMPTZ: cada uma usa sua base.
  const sinceDate = getLocalDateDaysAgo(WINDOW_DAYS, tz);
  const sinceTs = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();

  const [diaryRes, mealRes, planRes] = await Promise.all([
    admin.from("diary_entries").select("user_id").in("user_id", userIds).gte("date", sinceDate),
    admin.from("meals").select("user_id").in("user_id", userIds).gte("data_hora", sinceTs),
    admin.from("weekly_plans").select("user_id").in("user_id", userIds).gte("week_start", sinceDate),
  ]);

  const toSet = (rows: any[] | null | undefined) =>
    new Set((rows ?? []).map((r: any) => r.user_id).filter(Boolean));

  return {
    diary: toSet(diaryRes.data),
    meal: toSet(mealRes.data),
    plan: toSet(planRes.data),
  };
}

export type UsualWindow = "manhã" | "tarde" | "noite" | "madrugada";

/**
 * Janela de horário habitual POR USUÁRIO, em batch — espelho da lógica de hora
 * modal de `computeMayaPersona` (app_events dos últimos 14 dias), para o cron de
 * recordatórios ajustar o horário de envio sem disparar N consultas individuais.
 */
export async function computeUsualWindows(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userIds: string[],
  tz: string,
): Promise<Map<string, UsualWindow>> {
  const result = new Map<string, UsualWindow>();
  if (userIds.length === 0) return result;

  const since14 = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
  const { data: events } = await admin
    .from("app_events")
    .select("user_id, created_at")
    .in("user_id", userIds)
    .gte("created_at", since14);

  const hoursByUser = new Map<string, Map<number, number>>();
  for (const e of (events ?? []) as any[]) {
    if (!e.user_id || !e.created_at) continue;
    const h = parseInt(getLocalTimeFromISO(e.created_at, tz).slice(0, 2), 10);
    if (Number.isNaN(h)) continue;
    let byHour = hoursByUser.get(e.user_id);
    if (!byHour) {
      byHour = new Map();
      hoursByUser.set(e.user_id, byHour);
    }
    byHour.set(h, (byHour.get(h) ?? 0) + 1);
  }

  for (const [uid, byHour] of hoursByUser) {
    let bestHour = -1;
    let bestCount = 0;
    for (const [h, c] of byHour) if (c > bestCount) { bestCount = c; bestHour = h; }
    if (bestHour >= 0) result.set(uid, hourToWindow(bestHour) as UsualWindow);
  }

  return result;
}
