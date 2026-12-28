import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { hasActiveSubscription, subscriptionRequired } from "@/lib/subscription-guard";
import { buildHomeMessagePrompt } from "@/lib/maya";
import { fetchMayaContext, toMayaInput, buildRecentChatTopics } from "@/lib/maya-context";
import { computeSignals } from "@/lib/signals";
import { reconcileActiveAction, pickActionAnchor, proposeAction, actionCta, getRecentActionKinds, type ActiveActionState } from "@/lib/maya-action";
import { callLLM } from "@/lib/llm";
import { getLocalDate, getUserTimezone, getCurrentHour } from "@/lib/utils";
import { NEGATIVE_MOODS, MAYA_MODEL } from "@/lib/maya-constants";
import { NextRequest, NextResponse } from "next/server";
import { getMayaPersona } from "@/lib/maya-persona";
import { tUser } from "@/lib/server-i18n";

// Previne "cache stampede": requisições concorrentes do MESMO usuário (ex.: mount
// + remount do router.refresh) compartilham UMA única geração. Sem isso, cada
// requisição gera uma fala diferente (temperature 0.75) e a home "pisca" várias
// mensagens até uma delas vencer.
const inFlight = new Map<string, Promise<{ message: string; state: string; action?: { label: string; href: string } }>>();

// ── Helpers ─────────────────────────────────────────────────────────────

function detectState(input: {
  hasTodayCheckIn: boolean;
  todayMood: string | null;
  lastSleepQuality: number | null;
  anyNegativePattern: boolean;
  anyPersistentConcern: boolean;
}): string {
  // Concern vence: padrão negativo recente OU um padrão que já dura dias/semanas.
  if (input.anyNegativePattern || input.anyPersistentConcern) return "concern";
  // Celebration: dormiu bem + check-in feito + humor positivo.
  if (
    input.hasTodayCheckIn &&
    input.lastSleepQuality !== null &&
    input.lastSleepQuality >= 4 &&
    input.todayMood &&
    !NEGATIVE_MOODS.has(input.todayMood)
  ) {
    return "celebration";
  }
  // Default
  return "greeting";
}

// ── Continuidade inteligente (chat ⇄ home) ──────────────────────────────
// A mesma Maya do chat é a da home. Mas a fala da home NÃO deve trocar a cada
// mensagem trocada — só quando a conversa recente realmente a contradiz ou traz
// algo que a invalida. Esta comparação rápida (Haiku, barata e determinística)
// decide isso; se falhar, é mais seguro MANTER a fala atual do que regenerar à toa.
async function chatContradictsHome(
  homeMessage: string,
  recentChat: Array<{ role: string; content: string }>,
  userId: string,
): Promise<boolean> {
  const transcript = recentChat
    .map((m) => `${m.role === "assistant" ? "Maya" : "Usuária(o)"}: ${m.content}`)
    .join("\n")
    .slice(0, 3000);

  const system =
    "Você é a guardiã da continuidade entre o chat da Maya e a fala dela na tela inicial (home). " +
    "Decida se a conversa recente torna a fala da home desatualizada ou contraditória.";

  const user =
    `Fala ATUAL da home da Maya:\n"${homeMessage}"\n\n` +
    `Conversa recente (da mais antiga para a mais nova):\n${transcript}\n\n` +
    `A fala da home precisa MUDAR porque a conversa a contradiz ou traz informação nova que a invalida ` +
    `(ex.: a home diz "vai treinar hoje" mas a pessoa acabou de dizer que não vai conseguir)? ` +
    `Responda SOMENTE "sim" ou "não".`;

  try {
    const llmPromise = callLLM(system, user, {
      maxTokens: 3,
      temperature: 0,
      // Classificador barato "sim/não" — NÃO é a voz da Maya; Haiku mantém a home
      // rápida no caminho de cache-hit e determinístico com temperature 0.
      model: "claude-haiku-4-5-20251001",
      feature: "maya_home_continuity",
      userId,
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("continuity timeout")), 8000),
    );
    const raw = await Promise.race([llmPromise, timeoutPromise]);
    return /^(sim|yes)\b/i.test(raw.trim());
  } catch {
    return false;
  }
}

// ── GET ──────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  if (!(await hasActiveSubscription(user.id))) return subscriptionRequired();

  const admin = getSupabaseAdmin();
  const userTz = req.nextUrl.searchParams.get("tz") || getUserTimezone();
  const today = getLocalDate(userTz);
  const currentHour = getCurrentHour(userTz);
  const firstName = ((user.user_metadata?.name as string) || "").split(" ")[0];
  const greeting = currentHour < 12 ? "Bom dia" : currentHour < 18 ? "Boa tarde" : "Boa noite";

  try {
    // ── Check cache ──
    const { data: prefs } = await admin
      .from("user_preferences")
      .select("context")
      .eq("user_id", user.id)
      .single();

    const context = (prefs?.context ?? {}) as Record<string, unknown>;
    const cached = context.maya_home_message as
      | { message: string; state: string; date: string; generatedAt?: string; action?: { label: string; href: string } }
      | undefined;

    // Ação da Maya (Jarvis): reconcilia a ação ativa. Se ela acabou de mudar
    // (fez / lembrou / soltou), força regeneração para a fala refletir isso.
    const reconciled = await reconcileActiveAction(admin, user.id, userTz);
    const actionChanged = reconciled.changed;
    const currentActionState = reconciled.state;

    if (cached?.date === today && cached.message && !actionChanged) {
      // Continuidade inteligente: a mesma Maya do chat é a da home, mas a fala
      // NÃO deve trocar a cada mensagem trocada. Só regenera se a conversa mais
      // recente (desde que esta fala foi gerada) realmente a contradiz/desatualiza.
      const since = cached.generatedAt || new Date(0).toISOString();
      const { data: recentChat } = await admin
        .from("chat_messages")
        .select("role, content, created_at")
        .eq("user_id", user.id)
        .or("chat_type.is.null,chat_type.eq.maya")
        .gt("created_at", since)
        .order("created_at", { ascending: false })
        .limit(20);

      const chatSinceGen = (recentChat ?? [])
        .slice()
        .reverse()
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.content);

      if (chatSinceGen.length === 0) {
        return NextResponse.json({ message: cached.message, state: cached.state, action: cached.action });
      }

      // Comparação rápida (Haiku, barata): a conversa invalida a fala da home?
      const contradicts = await chatContradictsHome(cached.message, chatSinceGen, user.id);
      if (!contradicts) {
        return NextResponse.json({ message: cached.message, state: cached.state, action: cached.action });
      }
      // senão, cai no fluxo de regeneração abaixo com o contexto do chat fresco
    }

    // Regenera sob dedup: se outra requisição deste usuário já está gerando,
    // compartilha a MESMA promessa (uma única fala do LLM, um único cache).
    const key = user.id;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = regenerateHomeMessage({ admin, userId: user.id, userTz, today, currentHour, firstName, context, currentActionState });
      inFlight.set(key, pending);
      pending.finally(() => {
        if (inFlight.get(key) === pending) inFlight.delete(key);
      });
    }
    const { message, state, action } = await pending;

    return NextResponse.json({ message, state, action });
  } catch (error) {
    console.error("GET /api/maya/home-message error:", error);
    // Nunca deixa a home "carregando" para sempre: devolve uma saudação simples
    // mesmo que o contexto, os sinais ou o LLM tenham falhado.
    return NextResponse.json({
      message: firstName
        ? `${greeting}, ${firstName}! Como está se sentindo hoje? 💜`
        : `${greeting}! Como está se sentindo hoje? 💜`,
      state: "greeting",
    });
  }
}

// ── Cache helper ──────────────────────────────────────────────────────────

async function cacheHomeMessage(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  context: Record<string, unknown>,
  message: string,
  state: string,
  date: string,
  action?: { label: string; href: string },
) {
  try {
    await admin
      .from("user_preferences")
      .update({
        context: {
          ...context,
          maya_home_message: { message, state, date, generatedAt: new Date().toISOString(), action },
        },
      })
      .eq("user_id", userId);
  } catch {
    /* best-effort */
  }
}

// ── Geração (extraída para dedup por usuário) ───────────────────────────

async function regenerateHomeMessage(opts: {
  admin: ReturnType<typeof getSupabaseAdmin>;
  userId: string;
  userTz: string;
  today: string;
  currentHour: number;
  firstName: string;
  context: Record<string, unknown>;
  currentActionState: ActiveActionState | null;
}): Promise<{ message: string; state: string; action?: { label: string; href: string } }> {
  const { admin, userId, userTz, today, currentHour, firstName, context, currentActionState } = opts;
  const greeting = currentHour < 12 ? "Bom dia" : currentHour < 18 ? "Boa tarde" : "Boa noite";

  // ── Fetch shared context + sinais (motor único) ──
  const [ctx, signalResult] = await Promise.all([
    fetchMayaContext(userId, { checkInLimit: 7, diaryLimit: 10, sleepLimit: 1, chatLimit: 30, tz: userTz }),
    computeSignals(userId, {
      firstName,
      gender: (context.gender as string) || "nao_dizer",
      language: (context.language as string) || "pt",
    }),
  ]);
  const allSignals = signalResult.signals ?? [];
  const careSignals = allSignals.filter((s) => s.feed.includes("care")).sort((a, b) => b.weight - a.weight);

  const gender = (context.gender as string) || "nao_dizer";
  const checks = ctx.checkIns as any[];
  const sleepLogs = ctx.sleepLogs as any[];

  // ── Detect greeting label ──
  const greetingLabels: Record<string, string> = {
    celebration: "Celebre algo positivo — use o que você sabe sobre a pessoa",
    concern: "Seja acolhedora — note que a pessoa pode estar num momento difícil",
  };

  const todayCheckIn = checks.find((c: any) => c.date === today);
  const hasTodayCheckIn = !!todayCheckIn;
  const todayMood = todayCheckIn?.mood_tags?.[0] || null;
  const lastSleepQuality = sleepLogs[0]?.quality ?? null;
  const badSleepCount = checks.slice(0, 3).filter((c: any) => c.slept_well === false).length;
  const anyNegativePattern = badSleepCount >= 2 ||
    (checks.slice(0, 3).filter((c: any) =>
      c.mood_tags?.length > 0 && NEGATIVE_MOODS.has(c.mood_tags[0])
    ).length >= 2);

  const anyPersistentConcern = careSignals.some(
    (s) => s.recurrence && (s.recurrence.stage === "persistente" || s.recurrence.stage === "cronico"),
  );
  const state = detectState({ hasTodayCheckIn, todayMood, lastSleepQuality, anyNegativePattern, anyPersistentConcern });

  // ── Recent chat topics (for continuity) ──
  const recentChatTopics = buildRecentChatTopics(ctx.chatMessages, today, userTz) || undefined;

  const persona = await getMayaPersona(admin, userId, { tz: userTz });

  // ── Ação da Maya (Jarvis): a ativa já veio reconciliada do GET; se não há, propõe ──
  let activeAction: ActiveActionState | null = currentActionState ?? null;
  if (!activeAction) {
    // Cooldown de 7 dias: âncoras usadas recentemente ficam de fora, para a Maya
    // não repetir a mesma ação todo dia.
    const recentKinds = await getRecentActionKinds(admin, userId, new Date(Date.now() - 7 * 86400000).toISOString());
    const anchor = pickActionAnchor(allSignals, { hasTodayCheckIn, exclude: recentKinds });
    if (anchor) {
      const inserted = await proposeAction(admin, userId, anchor, today);
      if (inserted) {
        activeAction = { actionText: anchor.actionText, rationale: anchor.rationale, anchorKind: anchor.anchorKind, mode: "propose" };
      }
    }
  }

  // ── CTA da ação: leva direto ao MÓDULO do app correspondente. Em "celebrate"
  // (ação feita) não há CTA de módulo — volta ao padrão "Conversar com a Maya". ──
  const lang = (context.language as string) || "pt";
  let action: { label: string; href: string } | undefined;
  if (activeAction && activeAction.mode !== "celebrate") {
    const cta = actionCta(activeAction.anchorKind);
    action = { label: tUser(lang, cta.labelKey), href: cta.href };
  }

  // ── Build MayaInput (fonte única: mesma persona/contexto do chat) ──
  const mayaInput = {
    ...toMayaInput(ctx, {
      name: firstName,
      gender,
      language: (context.language as string) || undefined,
      currentHour,
      currentDate: today,
      tz: userTz,
    }),
    recentChatTopics,
    greetingLabel: greetingLabels[state],
    // Se o push proativo já abriu a conversa hoje, a home CONTINUA em vez de
    // cumprimentar de novo (evita a abertura "duplicada" da Maya).
    alreadyOpenedToday: (context.maya_proactive as { lastSentDate?: string } | undefined)?.lastSentDate === today,
    careSignals: careSignals.slice(0, 3).map((s) => ({
      title: s.title,
      description: s.description,
      emoji: s.emoji,
      recurrence: s.recurrence
        ? { stage: s.recurrence.stage, consecutiveDays: s.recurrence.consecutiveDays }
        : undefined,
    })),
    persona,
    activeAction: activeAction ?? undefined,
  };

  // ── Generate message via LLM ──
  const { system, user: userPrompt } = buildHomeMessagePrompt(mayaInput);

  let message: string;
  let usedFallback = false;

  try {
    const llmPromise = callLLM(system, userPrompt, { maxTokens: 150, temperature: 0.75, model: MAYA_MODEL, feature: "maya_home", userId });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("LLM timeout")), 12000),
    );
    message = await Promise.race([llmPromise, timeoutPromise]);
    // Clean up common LLM artifacts
    message = message.replace(/^["']|["']$/g, "").trim();
    if (!message || message.length < 10) {
      throw new Error("Empty or too-short LLM response");
    }
  } catch (llmError) {
    console.error("LLM home-message failed, using fallback:", String(llmError).slice(0, 100));
    usedFallback = true;
    // ── Fallback: simple template (same spirit as old MayaHero but simpler) ──
    if (!hasTodayCheckIn) {
      if (badSleepCount >= 2) {
        message = `${greeting}, ${firstName}! Vi que você não dormiu bem de novo. Se quiser conversar sobre isso, estou aqui. 💜`;
      } else {
        message = `${greeting}, ${firstName}! Ainda não fez seu check-in hoje. Como está se sentindo?`;
      }
    } else if (todayMood && NEGATIVE_MOODS.has(todayMood)) {
      message = `${greeting}, ${firstName}. Vi que hoje não está fácil. Quer conversar sobre o que está pesando?`;
    } else {
      message = `${greeting}, ${firstName}! Que bom ter você aqui. Como está sendo seu dia?`;
    }
  }

  // ── Cache ──
  await cacheHomeMessage(admin, userId, context, message, state, today, action);

  // Log if fallback was used (helps monitoring)
  if (usedFallback) {
    console.log(`[home-message] Used fallback for user ${userId.slice(0, 8)}`);
  }

  return { message, state, action };
}
