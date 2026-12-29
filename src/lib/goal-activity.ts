import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Ponte agenda/semana ↔ meta. Um hábito ou rotina ajuda a meta mesmo sem estar
 * planejado como "passo" (goal_stages) — concluir uma tarefa/compromisso da
 * agenda ou uma tarefa da semana ligada à meta também conta como ter trabalhado
 * nela. Esta função devolve o timestamp (ms) da atividade concluída mais recente
 * de cada meta, para os cálculos de "meta parada" / "última atividade" usarem a
 * MESMA fonte (em vez de só olhar goal.updated_at + goal_stages.updated_at).
 */
export async function getGoalActivityLatestMs(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  goalIds: string[],
): Promise<Map<string, number>> {
  const latest = new Map<string, number>();
  if (goalIds.length === 0) return latest;

  const [agendaRes, weeklyRes] = await Promise.all([
    admin
      .from("agenda_items")
      .select("linked_goal_id, updated_at")
      .eq("user_id", userId)
      .eq("status", "concluida")
      .in("linked_goal_id", goalIds),
    admin
      .from("weekly_tasks")
      .select("linked_goal_id, updated_at")
      .eq("user_id", userId)
      .eq("status", "concluida")
      .in("linked_goal_id", goalIds),
  ]);

  const consider = (goalId: string | null, updatedAt: string | null) => {
    if (!goalId || !updatedAt) return;
    const ms = new Date(updatedAt).getTime();
    if (!Number.isFinite(ms)) return;
    const cur = latest.get(goalId) ?? 0;
    if (ms > cur) latest.set(goalId, ms);
  };

  for (const a of agendaRes.data ?? []) consider(a.linked_goal_id, a.updated_at);
  for (const w of weeklyRes.data ?? []) consider(w.linked_goal_id, w.updated_at);

  return latest;
}
