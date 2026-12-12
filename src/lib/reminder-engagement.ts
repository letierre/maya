import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getLocalDateDaysAgo } from "@/lib/utils";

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
