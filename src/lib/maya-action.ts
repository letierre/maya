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

// ── CTA da ação (âncora → módulo do app) ────────────────────────────

export interface ActionCta {
  labelKey: string;
  href: string;
}

/**
 * Mapeia cada âncora ao MÓDULO correspondente no app. As ações vêm primeiro dos
 * recursos que existem no app (com módulo + acompanhamento) — o CTA leva direto
 * para o módulo, em vez de cair no chat. `labelKey` é traduzido no servidor
 * (tUser) conforme o idioma do usuário.
 */
const ACTION_CTA: Record<ActionAnchorKind, ActionCta> = {
  breathing: { labelKey: "jarvis_cta_breathing", href: "/respiracao" },
  exercise: { labelKey: "jarvis_cta_exercise", href: "/corrida" },
  sleep: { labelKey: "jarvis_cta_sleep", href: "/sono" },
  checkin: { labelKey: "jarvis_cta_checkin", href: "/check-in" },
  goal: { labelKey: "jarvis_cta_goal", href: "/metas" },
  plan: { labelKey: "jarvis_cta_plan", href: "/agenda" },
};

export function actionCta(anchorKind: ActionAnchorKind): ActionCta {
  return ACTION_CTA[anchorKind];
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
      if ((data ?? []).length > 0) return true;
      // Fallback: a pessoa pode ter marcado respiração/meditação no check-in do
      // dia sem abrir o módulo de Pausa. O check-in é uma fonte legítima também.
      const { data: ci } = await admin
        .from("check_ins")
        .select("id")
        .eq("user_id", userId)
        .gte("date", fromDate)
        .lte("date", toDate)
        .or("breathing.eq.true,meditation.eq.true,meditation_prayer_breathing.eq.true")
        .limit(1);
      return (ci ?? []).length > 0;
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

/**
 * Âncoras usadas recentemente (cooldown de 7 dias). Evita que a Maya repita a
 * MESMA ação todo dia: depois de propor (e a pessoa não fazer) ou concluir uma
 * ação, aquela âncora fica em pausa por uma semana.
 */
export async function getRecentActionKinds(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  sinceIso: string,
): Promise<Set<ActionAnchorKind>> {
  const { data } = await admin
    .from("maya_actions")
    .select("anchor_kind")
    .eq("user_id", userId)
    .gte("created_at", sinceIso);
  return new Set((data ?? []).map((r) => r.anchor_kind as ActionAnchorKind));
}

// ── Escolha da âncora (assertividade) ──────────────────────────────

/**
 * Escolhe a âncora de maior prioridade a partir dos sinais. A ordem já embute o
 * "bloqueio de esforço": recuperação (sono/respiração) vem ANTES de exercício —
 * então quem dorme mal, está exausto/cansado ou em burnout nunca recebe `exercise`.
 * `exclude` recebe as âncoras usadas recentemente (cooldown) — a Maya não repete
 * a MESMA ação todo dia. A respiração só é proposta quando o humor negativo é um
 * padrão consecutivo (`mood`), não por um único dia ruim. Retorna null quando não
 * há sinal acionável (não propor sem motivo).
 */
export function pickActionAnchor(
  signals: Signal[],
  opts: { hasTodayCheckIn: boolean; exclude?: Set<ActionAnchorKind> },
): ActionAnchor | null {
  const byId = new Map(signals.map((s) => [s.id, s]));
  const ex = opts.exclude ?? new Set<ActionAnchorKind>();

  if (!ex.has("sleep") && byId.has("sleep")) {
    const s = byId.get("sleep")!;
    return { anchorKind: "sleep", actionText: "descansar mais cedo e priorizar o sono hoje", rationale: s.description };
  }
  if (!ex.has("breathing") && byId.has("mood")) {
    const s = byId.get("mood")!;
    return { anchorKind: "breathing", actionText: "fazer uma pausa de respiração de 5 minutos", rationale: s.description };
  }
  if (!ex.has("exercise") && byId.has("exercise")) {
    const s = byId.get("exercise")!;
    return { anchorKind: "exercise", actionText: "fazer uma caminhada leve de 15–20 minutos", rationale: s.description };
  }
  if (!ex.has("checkin") && !opts.hasTodayCheckIn) {
    return { anchorKind: "checkin", actionText: "fazer seu check-in de hoje", rationale: "ainda não registrou como está hoje" };
  }
  if (!ex.has("goal") && byId.has("goal_stale")) {
    const s = byId.get("goal_stale")!;
    return { anchorKind: "goal", actionText: "dar um passo na sua meta hoje", rationale: s.description };
  }
  if (!ex.has("plan") && (byId.has("plan_overdue") || byId.has("plan_empty_weekend"))) {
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
    const proposedDate = a.proposed_date || a.target_date || today;
    const done = await detectActionDone(admin, userId, a.anchor_kind, proposedDate, today, tz);
    const base = { actionText: a.action_text, rationale: a.rationale ?? "", anchorKind: a.anchor_kind };

    if (done) {
      await admin
        .from("maya_actions")
        .update({ status: "done", completed_at: new Date().toISOString(), completed_via: a.anchor_kind, updated_at: new Date().toISOString() })
        .eq("id", a.id);
      return { changed: true, state: { ...base, mode: "celebrate" } };
    }

    // A cadência de follow-up é governada pelo DIA do último acompanhamento
    // (`target_date`), não pela data da proposta. Inicialmente `target_date` é a
    // data da proposta; a cada lembrete avança para "hoje". Assim o lembrete
    // "gruda" o dia inteiro (a home não troca a fala 2× no mesmo dia) e a ação só
    // é liberada (missed) no dia SEGUINTE ao lembrete.
    const lastFollowupDate = a.target_date || proposedDate;
    const daysSinceFollowup = diffDays(lastFollowupDate, today);
    if (daysSinceFollowup >= 1) {
      if (a.followup_count >= 1) {
        // Já lembrou 1x e passou um dia inteiro — solta. Devolve state null para a
        // home propor a próxima (se houver sinal).
        await admin.from("maya_actions").update({ status: "missed", updated_at: new Date().toISOString() }).eq("id", a.id);
        return { changed: true, state: null };
      }
      // Primeiro lembrete (única vez), sem cobrança. `target_date` passa a ser hoje
      // para o lembrete permanecer até o dia seguinte (sem soltar na próxima abertura).
      await admin
        .from("maya_actions")
        .update({ followup_count: 1, target_date: today, updated_at: new Date().toISOString() })
        .eq("id", a.id);
      return { changed: true, state: { ...base, mode: "remind" } };
    }

    // Mesmo dia (da proposta ou do último lembrete), ainda não feito → continua
    // apoiando a MESMA ação (sem propor outra).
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
