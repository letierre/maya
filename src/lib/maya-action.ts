import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getLocalDate, getTimezoneOffset } from "@/lib/utils";
import { logError } from "@/lib/error-log";
import type { Signal } from "@/lib/signals";

/**
 * Máquina de estados da "ação da Maya" (Jarvis). A Maya propõe UMA ação por vez,
 * faz seguimento dela e detecta a conclusão pelos dados do app — nunca perguntando
 * "você fez?". O "quê" é determinístico (âncora verificável); a "fala" é do LLM.
 */

// ── Tipos ───────────────────────────────────────────────────────────

export type ActionAnchorKind = "exercise" | "breathing" | "sleep" | "checkin" | "goal" | "plan";
export type ActionStatus = "proposed" | "done" | "missed" | "declined" | "expired";
export type ActionMode = "propose" | "celebrate" | "remind" | "continue";

export interface MayaActionRow {
  id: string;
  user_id: string;
  action_text: string;
  anchor_kind: ActionAnchorKind;
  rationale: string | null;
  status: ActionStatus;
  proposed_date: string | null;
  target_date: string | null;
  followup_count: number;
  completed_at: string | null;
  completed_via: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActionAnchor {
  anchorKind: ActionAnchorKind;
  actionText: string;
  rationale: string;
}

/** Estado da ação a refletir na fala da home. */
export interface ActiveActionState {
  actionText: string;
  rationale: string;
  anchorKind: ActionAnchorKind;
  mode: ActionMode; // celebrate | remind | continue (propose é tratado à parte)
}

// ── Helpers de data (centralizados) ────────────────────────────────

function localDayStartUtc(dateStr: string, tz: string): string {
  return `${dateStr}T00:00:00${getTimezoneOffset(tz, dateStr)}`;
}

/** Diferença em dias de `a` até `b` (YYYY-MM-DD). */
function diffDays(a: string, b: string): number {
  const da = new Date(a + "T00:00:00Z").getTime();
  const db = new Date(b + "T00:00:00Z").getTime();
  return Math.round((db - da) / 86400000);
}

/** Segunda-feira (YYYY-MM-DD) da semana que contém `dateStr`. */
function mondayOf(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z");
  const diff = (d.getUTCDay() + 6) % 7; // dias desde segunda
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

// ── Detecção de conclusão (âncora verificável) ─────────────────────

/** A ação foi concluída em algum dia do intervalo [fromDate, toDate]? */
export async function detectActionDone(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  anchorKind: ActionAnchorKind,
  fromDate: string,
  toDate: string,
  tz: string,
): Promise<boolean> {
  switch (anchorKind) {
    case "checkin": {
      const { count } = await admin
        .from("check_ins")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("date", fromDate)
        .lte("date", toDate);
      return (count ?? 0) > 0;
    }
    case "exercise": {
      // Fonte de verdade: sessão de corrida/caminhada finalizada a partir da data
      // da ação; fallback nos booleanos do check-in do período.
      const { data: runs } = await admin
        .from("running_sessions")
        .select("id")
        .eq("user_id", userId)
        .not("end_time", "is", null)
        .gte("start_time", localDayStartUtc(fromDate, tz))
        .limit(1);
      if (runs && runs.length > 0) return true;
      const { data: ci } = await admin
        .from("check_ins")
        .select("id")
        .eq("user_id", userId)
        .gte("date", fromDate)
        .lte("date", toDate)
        .or("walked.eq.true,ran.eq.true,strength_training.eq.true,exercise_walk.eq.true")
        .limit(1);
      return (ci ?? []).length > 0;
    }
    case "breathing": {
      const { data } = await admin
        .from("practice_sessions")
        .select("id")
        .eq("user_id", userId)
        .gte("date", fromDate)
        .lte("date", toDate)
        .in("kind", ["breathing", "meditation"])
        .limit(1);
      return (data ?? []).length > 0;
    }
    case "sleep": {
      const { data } = await admin
        .from("sleep_logs")
        .select("id")
        .eq("user_id", userId)
        .gte("date", fromDate)
        .lte("date", toDate)
        .gt("duration_min", 0)
        .limit(1);
      return (data ?? []).length > 0;
    }
    case "goal": {
      const { data: status } = await admin
        .from("goal_daily_status")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "avançou")
        .gte("date", fromDate)
        .lte("date", toDate)
        .limit(1);
      if ((status ?? []).length > 0) return true;
      const { data: agenda } = await admin
        .from("agenda_items")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "concluida")
        .gte("date", fromDate)
        .lte("date", toDate)
        .or("linked_goal_id.not.is.null,linked_action_id.not.is.null")
        .limit(1);
      return (agenda ?? []).length > 0;
    }
    case "plan": {
      const { data } = await admin
        .from("weekly_plans")
        .select("id")
        .eq("user_id", userId)
        .eq("week_start", mondayOf(fromDate))
        .not("main_focus", "is", null)
        .limit(1);
      return (data ?? []).length > 0;
    }
    default:
      return false;
  }
}

// ── Escolha da âncora (assertividade) ──────────────────────────────

/**
 * Escolhe a âncora de maior prioridade a partir dos sinais. A ordem já embute o
 * "bloqueio de esforço": recuperação (sono/respiração) vem ANTES de exercício —
 * então quem dorme mal, está exausto/cansado ou em burnout nunca recebe `exercise`.
 * Retorna null quando não há sinal acionável (não propor sem motivo).
 */
export function pickActionAnchor(
  signals: Signal[],
  opts: { hasTodayCheckIn: boolean; recentMoodNegative: boolean },
): ActionAnchor | null {
  const byId = new Map(signals.map((s) => [s.id, s]));

  if (byId.has("sleep")) {
    const s = byId.get("sleep")!;
    return { anchorKind: "sleep", actionText: "descansar mais cedo e priorizar o sono hoje", rationale: s.description };
  }
  if (byId.has("mood") || opts.recentMoodNegative) {
    const s = byId.get("mood");
    return {
      anchorKind: "breathing",
      actionText: "fazer uma pausa de respiração de 5 minutos",
      rationale: s?.description || "tem se sentido sobrecarregado(a) nos últimos dias",
    };
  }
  if (byId.has("exercise")) {
    const s = byId.get("exercise")!;
    return { anchorKind: "exercise", actionText: "fazer uma caminhada leve de 15–20 minutos", rationale: s.description };
  }
  if (!opts.hasTodayCheckIn) {
    return { anchorKind: "checkin", actionText: "fazer seu check-in de hoje", rationale: "ainda não registrou como está hoje" };
  }
  if (byId.has("goal_stale")) {
    const s = byId.get("goal_stale")!;
    return { anchorKind: "goal", actionText: "dar um passo na sua meta hoje", rationale: s.description };
  }
  if (byId.has("plan_overdue") || byId.has("plan_empty_weekend")) {
    const s = byId.get("plan_overdue") || byId.get("plan_empty_weekend");
    return { anchorKind: "plan", actionText: "planejar a próxima semana", rationale: s!.description };
  }
  return null;
}

// ── Reconciliação da ação ativa (segue / celebra / lembra / solta) ──

/**
 * Reconcilia a ação ativa (`proposed`) na abertura da home. Aplica transições
 * `done`/`missed`/`remind` com base nos dados e devolve o estado a refletir.
 * `changed=true` quando uma transição acabou de ser aplicada (força regeneração).
 */
export async function reconcileActiveAction(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  tz: string,
): Promise<{ changed: boolean; state: ActiveActionState | null }> {
  try {
    const today = getLocalDate(tz);

    const { data: active } = await admin
      .from("maya_actions")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "proposed")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!active) return { changed: false, state: null };

    const a = active as MayaActionRow;
    const fromDate = a.proposed_date || a.target_date || today;
    const done = await detectActionDone(admin, userId, a.anchor_kind, fromDate, today, tz);
    const base = { actionText: a.action_text, rationale: a.rationale ?? "", anchorKind: a.anchor_kind };

    if (done) {
      await admin
        .from("maya_actions")
        .update({ status: "done", completed_at: new Date().toISOString(), completed_via: a.anchor_kind, updated_at: new Date().toISOString() })
        .eq("id", a.id);
      return { changed: true, state: { ...base, mode: "celebrate" } };
    }

    const daysSince = diffDays(fromDate, today);
    if (daysSince >= 1) {
      if (a.followup_count >= 1) {
        // Já lembrou 1x — solta. Devolve state null para a home propor a próxima (se houver sinal).
        await admin.from("maya_actions").update({ status: "missed", updated_at: new Date().toISOString() }).eq("id", a.id);
        return { changed: true, state: null };
      }
      // Primeiro lembrete (única vez), sem cobrança.
      await admin.from("maya_actions").update({ followup_count: 1, updated_at: new Date().toISOString() }).eq("id", a.id);
      return { changed: true, state: { ...base, mode: "remind" } };
    }

    // Mesmo dia, ainda não feito → continua apoiando a MESMA ação (sem propor outra).
    return { changed: false, state: { ...base, mode: "continue" } };
  } catch (err) {
    // Tabela ainda não criada (migration 082) ou erro de query → degrada sem ação.
    logError({ path: "maya-action reconcileActiveAction", message: String(err), userId });
    return { changed: false, state: null };
  }
}

/** Insere uma nova ação `proposed` (o índice único parcial impede duplicar a ativa). */
export async function proposeAction(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  anchor: ActionAnchor,
  today: string,
): Promise<MayaActionRow | null> {
  try {
    const { data } = await admin
      .from("maya_actions")
      .insert({
        user_id: userId,
        action_text: anchor.actionText,
        anchor_kind: anchor.anchorKind,
        rationale: anchor.rationale,
        status: "proposed",
        proposed_date: today,
        target_date: today,
        followup_count: 0,
      })
      .select("id")
      .single();
    return (data as MayaActionRow) ?? null;
  } catch (err) {
    // Violação do índice único (ação ativa já existe por corrida) → não duplica.
    logError({ path: "maya-action proposeAction", message: String(err), userId });
    return null;
  }
}
