import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getLatestInsights, type SpecialistInsights } from "@/lib/specialists";
import { calculateStreak, getWeekMondayDate, getLocalDate, getLocalDateFromISO, getLocalTimeFromISO, relativeDayLabel, relativeDayOffset, relativeDayWordRegex, addDaysToYMD } from "@/lib/utils";
import { habitAnswered } from "@/lib/checkin-answered";
import { getMoodById, getMoodLabel } from "@/lib/checkin-moods";
import { embedQuery, toPgVector } from "@/lib/embeddings";
import { logError } from "@/lib/error-log";
import { getGoalActivityLatestMs } from "@/lib/goal-activity";
import type {
  GoalSummary,
  WeekPlanSummary,
  SpecialistSummaries,
  MayaInput,
} from "@/lib/maya";

/**
 * Fonte única de contexto da Maya. Cada superfície (chat, home, planejamento,
 * nudge) busca o mesmo conjunto de dados daqui — em vez de cada uma montar o
 * próprio `Promise.all` e repetir o mapeamento de metas/semana/check-in.
 */

// ── Tipos ───────────────────────────────────────────────────────────

export interface FetchMayaContextOptions {
  checkInLimit?: number;
  diaryLimit?: number;
  sleepLimit?: number;      // 0 = não busca sono
  chatLimit?: number;       // 0 = não busca chat recente
  weekStart?: string;       // semana atual (default: semana de hoje)
  weekPlanWithTasks?: boolean;
  includeFinancials?: boolean;
  includeAreaVisions?: boolean;
  includeQuarterly?: boolean;
  includeAgenda?: boolean;
  tz?: string;              // IANA timezone p/ datas locais (memórias, etc.)
}

export interface MayaContext {
  prefs: Record<string, unknown> | null;
  checkIns: Record<string, unknown>[];
  diaryEntries: Record<string, unknown>[];
  memories: string[];
  /** Preferências declaradas (kind='preference') — separadas para o gate de assertividade. */
  preferences: string[];
  memorySummaries: string[];
  rawGoals: Record<string, unknown>[];
  /** Meta → timestamp (ms) da atividade concluída mais recente (agenda + semana). */
  goalActivityMs: Map<string, number>;
  weekPlanRaw: Record<string, unknown> | null;
  sleepLogs: Record<string, unknown>[];
  chatMessages: { role: string; content: string; created_at?: string }[];
  financialTransactions: Record<string, unknown>[];
  areaVisions: Record<string, unknown>[];
  agendaItems: Record<string, unknown>[];
  quarterlyCycle: Record<string, unknown> | null;
  latestInsights: SpecialistInsights | null;
}

// ── Fetch (uma única rajada de queries compartilhadas) ───────────────

/** Formata uma memória com RÓTULO RELATIVO ("hoje"/"ontem"/"há N dias") em vez
 *  de data crua, e acrescenta QUANDO o acontecimento ocorre (event_date ou
 *  temporal_hint) — a Maya nunca faz conta de calendário. */
function formatMemory(m: Record<string, unknown>, todayStr?: string, tz?: string): string {
  let fact = (m.fact as string) || "";
  const createdAt = m.created_at as string | undefined;
  const day = createdAt ? relativeDayLabel(getLocalDateFromISO(createdAt, tz), todayStr) : "";
  let when = "";
  if (m.event_date) {
    when = relativeDayLabel(String(m.event_date), todayStr) || `em ${String(m.event_date)}`;
  } else if (m.temporal_hint) {
    // Uma referência vaga ("amanhã") gravada ontem não pode ficar "amanhã" para
    // sempre: re-ancora pelo DIA em que a memória foi escrita. "amanhã" dito
    // ontem → "hoje"; "amanhã" dito há 3 dias → já passou.
    const hint = String(m.temporal_hint);
    const offset = relativeDayOffset(hint);
    if (offset !== null && createdAt) {
      const eventDate = addDaysToYMD(getLocalDateFromISO(createdAt, tz), offset);
      const label = relativeDayLabel(eventDate, todayStr);
      when = label || hint;
      // Corrige também a palavra relativa embutida no texto do fato.
      fact = fact.replace(relativeDayWordRegex(offset), when);
    } else {
      when = hint;
    }
  }
  const prefix = day ? `${day}: ` : "";
  const suffix = when ? ` (${when})` : "";
  return `${prefix}${fact}${suffix}`;
}

/** Formata um resumo compilado (L3) com rótulo relativo do fim do período —
 *  para a Maya saber de QUANDO é aquele essencial, sem fazer conta de calendário. */
function formatSummary(s: Record<string, unknown>, todayStr?: string): string {
  const summary = (s.summary as string) || "";
  const end = s.period_end ? relativeDayLabel(String(s.period_end), todayStr) : "";
  const prefix = end ? `${end}: ` : "";
  return `${prefix}${summary}`;
}

/** Recall por gatilho: embute `query` (a mensagem atual do usuário) e busca as
 *  memórias mais relevantes de QUALQUER época via pgvector. É o que faz a Maya
 *  "lembrar como amiga" — puxa o que importa, não só o que é recente. */
export async function fetchTriggeredMemories(
  userId: string,
  query: string,
  opts: { todayStr?: string; tz?: string; limit?: number } = {},
): Promise<string[]> {
  const queryText = query.trim();
  if (!queryText) return [];

  const todayStr = opts.todayStr || getLocalDate(opts.tz);
  const limit = opts.limit ?? 6;

  let vec: number[];
  try {
    vec = await embedQuery(queryText, { userId, feature: "maya_memory_embeddings" });
  } catch (e) {
    logError({ path: "maya-context fetchTriggeredMemories embed", message: String(e), userId });
    return [];
  }
  if (!vec || vec.length === 0) return [];

  const admin = getSupabaseAdmin();
  const { data, error } = await admin.rpc("match_memory_facts", {
    p_user_id: userId,
    query_embedding: toPgVector(vec),
    match_count: limit,
  });
  if (error) {
    logError({ path: "maya-context fetchTriggeredMemories rpc", message: String(error.message ?? error), userId });
    return [];
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => formatMemory(r, todayStr, opts.tz));
}

export async function fetchMayaContext(
  userId: string,
  opts: FetchMayaContextOptions = {},
): Promise<MayaContext> {
  const admin = getSupabaseAdmin();
  const today = getLocalDate(opts.tz);
  const weekStart = opts.weekStart || getWeekMondayDate();

  const keys: string[] = [];
  const tasks: any[] = [];
  const add = (key: string, p: any) => { keys.push(key); tasks.push(p); };

  // Núcleo compartilhado por todas as Mayas.
  add("prefs", admin.from("user_preferences").select("context").eq("user_id", userId).single());
  add("checkIns", admin.from("check_ins").select("*").eq("user_id", userId).order("date", { ascending: false }).limit(opts.checkInLimit ?? 7));
  add("diaryEntries", admin.from("diary_entries").select("*").eq("user_id", userId).order("date", { ascending: false }).limit(opts.diaryLimit ?? 10));
  add("memories", admin.from("user_memories").select("fact, kind, created_at, event_date, temporal_hint").eq("user_id", userId).eq("archived", false).order("created_at", { ascending: false }).limit(60));
  add("memorySummaries", admin.from("memory_summaries").select("summary, period_start, period_end, granularity").eq("user_id", userId).eq("stale", false).order("period_end", { ascending: false }).limit(10));
  add("rawGoals", admin.from("goals")
    .select("*, goal_stages(*, goal_actions(*))")
    .eq("user_id", userId).eq("status", "ativa")
    .order("created_at", { ascending: true })
    .order("position", { foreignTable: "goal_stages", ascending: true }));
  add("weekPlanRaw", admin.from("weekly_plans")
    .select(opts.weekPlanWithTasks ? "*, weekly_tasks(*), weekly_reviews(*)" : "*, weekly_reviews(*), weekly_focus_goals(goal_id)")
    .eq("user_id", userId).eq("week_start", weekStart).maybeSingle());
  add("latestInsights", getLatestInsights(userId).catch(() => null));

  // Extras opcionais (por superfície).
  const sleepLimit = opts.sleepLimit ?? 0;
  if (sleepLimit > 0) {
    add("sleepLogs", admin.from("sleep_logs").select("*").eq("user_id", userId).order("date", { ascending: false }).limit(sleepLimit));
  }
  const chatLimit = opts.chatLimit ?? 0;
  if (chatLimit > 0) {
    add("chatMessages", admin.from("chat_messages").select("role, content, created_at").eq("user_id", userId)
      .or("chat_type.is.null,chat_type.eq.maya")
      .order("created_at", { ascending: false }).limit(chatLimit));
  }
  if (opts.includeFinancials) {
    add("financialTransactions", admin.from("financial_transactions")
      .select("amount, type").eq("user_id", userId)
      .gte("date", `${today.slice(0, 7)}-01`).lte("date", `${today.slice(0, 7)}-31`));
  }
  if (opts.includeAreaVisions) {
    add("areaVisions", admin.from("area_visions").select("*").eq("user_id", userId).order("area", { ascending: true }));
  }
  if (opts.includeQuarterly) {
    add("quarterlyCycle", admin.from("quarterly_cycles")
      .select("*, key_results(*), quarterly_reviews(*)")
      .eq("user_id", userId).eq("status", "active")
      .order("position", { foreignTable: "key_results", ascending: true }).maybeSingle());
  }
  if (opts.includeAgenda) {
    add("agendaItems", admin.from("agenda_items")
      .select("title, item_type, date, start_time, due_date")
      .eq("user_id", userId)
      .eq("status", "pendente")
      .eq("excluded", false)
      .gte("date", today)
      .order("date", { ascending: true })
      .order("start_time", { ascending: true, nullsFirst: false })
      .limit(20));
  }

  const results = await Promise.all(tasks);

  const ctx: MayaContext = {
    prefs: null,
    checkIns: [],
    diaryEntries: [],
    memories: [],
    preferences: [],
    memorySummaries: [],
    rawGoals: [],
    goalActivityMs: new Map(),
    weekPlanRaw: null,
    sleepLogs: [],
    chatMessages: [],
    financialTransactions: [],
    areaVisions: [],
    agendaItems: [],
    quarterlyCycle: null,
    latestInsights: null,
  };

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const res = results[i];
    switch (key) {
      case "prefs": ctx.prefs = res?.data ?? null; break;
      case "checkIns": ctx.checkIns = res?.data ?? []; break;
      case "diaryEntries": ctx.diaryEntries = res?.data ?? []; break;
      case "memories": {
        const rows = (res?.data ?? []) as any[];
        ctx.memories = rows.filter((m) => m.kind !== "preference").map((m) => formatMemory(m, today, opts.tz));
        ctx.preferences = rows.filter((m) => m.kind === "preference").map((m) => (m.fact as string) || "").filter(Boolean);
        break;
      }
      case "memorySummaries": ctx.memorySummaries = (res?.data ?? []).map((s: any) => formatSummary(s, today)); break;
      case "rawGoals": ctx.rawGoals = res?.data ?? []; break;
      case "weekPlanRaw": ctx.weekPlanRaw = res?.data ?? null; break;
      case "latestInsights": ctx.latestInsights = res ?? null; break;
      case "sleepLogs": ctx.sleepLogs = res?.data ?? []; break;
      case "chatMessages": ctx.chatMessages = res?.data ?? []; break;
      case "financialTransactions": ctx.financialTransactions = res?.data ?? []; break;
      case "areaVisions": ctx.areaVisions = res?.data ?? []; break;
      case "agendaItems": ctx.agendaItems = res?.data ?? []; break;
      case "quarterlyCycle": ctx.quarterlyCycle = res?.data ?? null; break;
    }
  }

  // Atividade concluída ligada às metas (agenda + semana) — hábitos/rotinas que
  // ajudam a meta contam como "trabalhei nela", mesmo sem ser um passo concluído.
  const activeGoalIds = ctx.rawGoals.map((g) => (g.id as string) ?? "").filter(Boolean);
  if (activeGoalIds.length > 0) {
    ctx.goalActivityMs = await getGoalActivityLatestMs(admin, userId, activeGoalIds);
  }

  return ctx;
}

// ── Mapeamentos unificados ──────────────────────────────────────────

/** Ponte check-in ↔ meta: identifica qual atividade física do check-in de HOJE
 *  corresponde a uma meta ativa (pelo título). Devolve o rótulo da atividade
 *  ("correu", "caminhou", "musculação") ou null. Usa o mesmo vocabulário dos
 *  "positives" do check-in (buildCheckInRecord). */
const EXERCISE_HINTS: Array<{ positive: string; re: RegExp }> = [
  { positive: "correu", re: /corr|corrid|run/i },
  { positive: "caminhou", re: /caminh|walk/i },
  { positive: "musculação", re: /muscul|academia|forç|forc|trein|strength/i },
];

function goalActivityMatch(title: string, positives: string[]): string | null {
  if (positives.length === 0) return null;
  const t = title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  // Atividade específica nomeada no título da meta.
  for (const { positive, re } of EXERCISE_HINTS) {
    if (positives.includes(positive) && re.test(t)) return positive;
  }

  // Meta genérica de exercício/atividade física: qualquer exercício de hoje conta.
  if (/exerc|atividad|trein|academia/i.test(t)) {
    if (positives.includes("correu")) return "correu";
    if (positives.includes("caminhou")) return "caminhou";
    if (positives.includes("musculação")) return "musculação";
    if (positives.includes("exercício")) return "exercício";
  }
  return null;
}

/** Resumo de metas ativas (unifica os 3 cálculos anteriores; usa `target_date`).
 *  `todayPositives` são as atividades do check-in de HOJE — se uma meta foi
 *  trabalhada hoje, `daysInactive` zera e `activityToday` marca o avanço. */
export function buildGoalSummaries(
  rawGoals: Record<string, unknown>[],
  todayPositives: string[] = [],
  goalActivityMs: Map<string, number> = new Map(),
): GoalSummary[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return rawGoals.map((g) => {
    const stages = (g.goal_stages as Record<string, unknown>[]) || [];
    const totalStages = stages.length;
    const doneStages = stages.filter((s) => s.status === "concluida").length;
    const pct = totalStages > 0 ? Math.round((doneStages / totalStages) * 100) : 0;

    const timestamps: number[] = [new Date(g.updated_at as string).getTime()];
    for (const s of stages) {
      timestamps.push(new Date(s.updated_at as string).getTime());
      for (const a of (s.goal_actions as Record<string, unknown>[]) || []) {
        timestamps.push(new Date(a.updated_at as string).getTime());
      }
    }
    // Hábitos/rotinas concluídos na agenda ou na semana também contam como
    // "trabalhei na meta" — zera daysInactive quando feitos hoje.
    const activityMs = goalActivityMs.get(g.id as string);
    if (activityMs) timestamps.push(activityMs);
    const lastActive = new Date(Math.max(...timestamps));
    lastActive.setHours(0, 0, 0, 0);
    const activityToday = goalActivityMatch(g.title as string, todayPositives);
    const daysInactive = activityToday ? 0 : Math.floor((today.getTime() - lastActive.getTime()) / 86_400_000);

    let nextAction: string | null = null;
    for (const s of stages) {
      if (s.status !== "concluida") {
        const pendingAction = ((s.goal_actions as Record<string, unknown>[]) || []).find((a) => a.status === "pendente");
        if (pendingAction) { nextAction = pendingAction.title as string; break; }
        break;
      }
    }

    const daysUntilDeadline = g.target_date
      ? Math.floor((new Date(g.target_date as string).getTime() - today.getTime()) / 86_400_000)
      : null;

    return {
      title: g.title as string,
      area: g.area as string,
      pct,
      daysInactive,
      activityToday: activityToday ?? undefined,
      nextAction,
      daysUntilDeadline,
      guardianName: (g.guardian_name as string) || null,
      reward: (g.reward as string) || null,
      punishment: (g.punishment as string) || null,
    };
  });
}

/** Resumo da semana atual (usa `week_score` — corrige o bug `score`). */
export function buildWeekPlanSummary(weekPlanRaw: Record<string, unknown> | null): WeekPlanSummary | null {
  if (!weekPlanRaw) return null;
  const reviews = (weekPlanRaw.weekly_reviews as Record<string, unknown>[]) || [];
  const review = reviews[0] ?? null;
  return {
    mainFocus: weekPlanRaw.main_focus as string,
    focusGoalCount: ((weekPlanRaw.weekly_focus_goals as unknown[]) || []).length,
    hasReview: !!review,
    reviewScore: review ? (review.week_score as number) : null,
  };
}

/** Transcrição da conversa recente do chat (papéis explícitos, ordem cronológica).
 *  Cada linha ganha o prefixo [dia HH:MM] para a Maya situar QUANDO cada
 *  mensagem aconteceu — mesma convenção usada no chat (hoje/ontem/há N dias). */
export function buildRecentChatTopics(
  messages: { role: string; content: string; created_at?: string }[],
  todayStr?: string,
  tz?: string,
): string {
  return (messages || [])
    .filter((m) => m.role === "assistant" || m.role === "user")
    .reverse()
    .map((m) => {
      const day = m.created_at
        ? relativeDayLabel(getLocalDateFromISO(m.created_at, tz), todayStr)
        : "";
      const time = m.created_at ? getLocalTimeFromISO(m.created_at, tz) : "";
      const prefix = day ? `[${day}${time ? " " + time : ""}] ` : "";
      return `${prefix}${m.role === "assistant" ? "Maya" : "Usuário"}: ${m.content?.slice(0, 200)}`;
    })
    .join("\n");
}

/** Streak de check-ins consecutivos (delega a `calculateStreak`). */
export function computeStreak(checkIns: Record<string, unknown>[]): number {
  return calculateStreak(checkIns.map((c) => c.date as string));
}

/** Resumos dos especialistas (extrai `.summary` — corrige o cast errado do planejamento). */
export function buildSpecialistSummaries(insights: SpecialistInsights | null): SpecialistSummaries | undefined {
  if (!insights || typeof insights !== "object") return undefined;
  const summaries: SpecialistSummaries = {};
  if (insights.psychology?.summary) summaries.psychology = insights.psychology.summary;
  if (insights.sleep?.summary) summaries.sleep = insights.sleep.summary;
  if (insights.nutrition?.summary) summaries.nutrition = insights.nutrition.summary;
  if (insights.physical?.summary) summaries.physical = insights.physical.summary;
  if (insights.goals?.summary) summaries.goals = insights.goals.summary;
  if (insights.finance?.summary) summaries.finance = insights.finance.summary;
  if (insights.spirituality?.summary) summaries.spirituality = insights.spirituality.summary;
  if (insights.philosophy?.summary) summaries.philosophy = insights.philosophy.summary;
  return Object.keys(summaries).length > 0 ? summaries : undefined;
}

function buildCheckInRecord(c: Record<string, unknown>, gender: string, tz?: string) {
  return {
    date: c.date as string,
    feeling: (c.feeling as string) || "",
    moodTags: ((c.mood_tags as string[]) || []).map((id) => {
      const chip = getMoodById(id);
      return chip ? getMoodLabel(chip, gender) : id;
    }),
    // Horário em que o humor foi registrado (para a Maya saber quando foi).
    moodAt: (c.mood_at as string) ? getLocalTimeFromISO(c.mood_at as string, tz) : "",
    positives: [
      // Exercício granular (fallback pro agregado legado pré-split).
      c.walked && "caminhou",
      c.ran && "correu",
      c.strength_training && "musculação",
      (!c.walked && !c.ran && !c.strength_training && c.exercise_walk) && "exercício",
      c.ate_well && "comeu bem",
      c.drank_water && "água",
      c.slept_well && "dormiu bem",
      // Pausa granular — "orou" deve continuar sendo oração, não virar "meditou".
      c.meditation && "meditou",
      c.prayer && "orou",
      c.breathing && "respirou",
      (!c.meditation && !c.prayer && !c.breathing && c.meditation_prayer_breathing) && "meditou/orou",
      c.creative_activity && "criatividade",
      c.did_something_enjoyable && "algo que gostou",
      c.worked_on_goals && "metas",
      c.talked_to_someone && "conversou",
    ].filter(Boolean) as string[],
    negatives: [
      !c.exercise_walk && habitAnswered(c, "exercise_walk") && "exercício",
      !c.ate_well && habitAnswered(c, "ate_well") && "comeu bem",
      !c.drank_water && habitAnswered(c, "drank_water") && "água",
      !c.slept_well && habitAnswered(c, "slept_well") && "dormiu bem",
      !c.did_something_enjoyable && habitAnswered(c, "did_something_enjoyable") && "algo que gostou",
      !c.worked_on_goals && habitAnswered(c, "worked_on_goals") && "metas",
    ].filter(Boolean) as string[],
  };
}

// ── Monta o MayaInput (shape do prompt) a partir do contexto ─────────

export interface MayaInputProfile {
  name: string;
  gender: string;
  language?: string;
  currentHour?: number;
  currentDate?: string;
  tz?: string;
}

export function toMayaInput(ctx: MayaContext, p: MayaInputProfile): MayaInput {
  // `ctx.prefs` é a linha `user_preferences` (`{ context: {...} }`); o contexto
  // real (perfil, porquês, cache de nudge/home) vive dentro de `context`.
  const context = (ctx.prefs?.context ?? {}) as Record<string, unknown>;

  // Atividades do check-in de HOJE — alimentam a ponte check-in ↔ meta.
  const todayCheckIn = p.currentDate ? ctx.checkIns.find((c) => c.date === p.currentDate) : undefined;
  const todayPositives = todayCheckIn ? buildCheckInRecord(todayCheckIn, p.gender, p.tz).positives : [];

  return {
    profile: {
      name: p.name,
      gender: p.gender,
      has_medication: context.has_medication === true,
      has_faith: context.has_faith === true,
      has_creative_hobby: context.has_creative_hobby === true,
    },
    recentCheckIns: ctx.checkIns.map((c) => buildCheckInRecord(c, p.gender, p.tz)),
    recentDiary: ctx.diaryEntries.map((d) => ({
      date: d.date as string,
      content: (d.content as string) || "",
      mood: (d.mood as number) ?? null,
      time: (d.created_at as string) ? getLocalTimeFromISO(d.created_at as string, p.tz) : "",
    })),
    memories: ctx.memories,
    preferences: ctx.preferences,
    memorySummaries: ctx.memorySummaries,
    porques: ((context.porques as Array<Record<string, unknown>>) || []).map((q) => ({
      id: (q.id as string) || "",
      text: (q.text as string) || "",
      photoPath: (q.photo_path as string) || (q.photoPath as string) || null,
    })),
    streak: computeStreak(ctx.checkIns),
    currentHour: p.currentHour,
    currentDate: p.currentDate,
    activeGoals: buildGoalSummaries(ctx.rawGoals, todayPositives, ctx.goalActivityMs),
    weekPlan: buildWeekPlanSummary(ctx.weekPlanRaw),
    language: p.language,
    specialistSummaries: buildSpecialistSummaries(ctx.latestInsights),
    areaVisions: (ctx.areaVisions || [])
      .map((v) => ({ area: v.area as string, statement: (v.statement as string) || "" }))
      .filter((v) => v.statement.trim()),
    agenda: (ctx.agendaItems || []).length > 0
      ? (ctx.agendaItems || []).map((a) => ({
          date: a.date as string,
          title: (a.title as string) || "",
          time: a.start_time ? String(a.start_time).slice(0, 5) : null,
          itemType: (a.item_type as string) || "tarefa",
        }))
      : undefined,
  };
}
