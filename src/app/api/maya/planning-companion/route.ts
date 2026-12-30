import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { hasActiveSubscription, subscriptionRequired } from "@/lib/subscription-guard";
import { buildMayaSystemPrompt } from "@/lib/maya";
import { fetchMayaContext, toMayaInput, buildRecentChatTopics } from "@/lib/maya-context";
import { getWeekMondayDate, getCurrentHour, addDaysToYMD } from "@/lib/utils";
import { filterActiveAgenda } from "@/lib/agenda-repeat";
import { computeCareSignals } from "@/lib/care-signals";
import { callLLM } from "@/lib/llm";
import { NextResponse } from "next/server";
import type { SuggestedTask } from "@/types";

// ── Types ──────────────────────────────────────────────────────────

interface PlanState {
  stones: (string | null)[];
  areasWithTasks: string[];
  emptyAreas: string[];
  totalTasks: number;
  doneTasks: number;
  linkedGoalIds: string[];
  areaTasks?: { area: string; total: number; done: number; titles: string[] }[];
}

interface FinanceSummary {
  income: number;
  expenses: number;
  balance: number;
}

interface PlanInsight {
  emoji: string;
  title: string;
  description: string;
}

interface PrevWeekSummary {
  weekStart: string;
  mainFocus: string | null;
  totalTasks: number;
  doneTasks: number;
  perArea: { area: string; total: number; done: number }[];
  reviewScore: number | null;
}

interface ActiveKR {
  title: string;
  current: number;
  target: number;
  unit: string;
  pct: number;
  area: string | null;
  status: string;
  linkedGoalTitle: string | null;
}

interface ActiveQuarterlyCycle {
  label: string;
  theme: string | null;
  keyResults: ActiveKR[];
  totalKRs: number;
  doneKRs: number;
  avgPct: number;
}

interface PlanningCompanionResponse {
  greeting: string;
  strategicFeedback: string;
  patterns?: string[];
  suggestedStones?: { rank: 1 | 2 | 3; text: string; rationale: string; area?: string }[];
  areaSuggestions?: {
    area: string;
    areaLabel: string;
    message: string;
    suggestedTasks: { title: string; taskType: "manutencao" | "crescimento" }[];
  }[];
}

// ── Area labels ────────────────────────────────────────────────────

const AREA_LABELS: Record<string, string> = {
  saude: "Saúde", carreira: "Carreira", financas: "Finanças",
  relacionamentos: "Relacionamentos", desenvolvimento: "Mente",
  familia: "Família", lazer: "Lazer", espiritualidade: "Espiritualidade",
};

const AREA_EMOJIS: Record<string, string> = {
  saude: "💚", carreira: "💼", financas: "💰",
  relacionamentos: "❤️", desenvolvimento: "🧠",
  familia: "🏡", lazer: "🌊", espiritualidade: "✨",
};

// ── Planning-specific system prompt ────────────────────────────────

function buildPlanningPrompt(
  planState: PlanState,
  quarterlyData?: ActiveQuarterlyCycle | null,
  areaVisions?: { area: string; statement: string }[],
  previousWeeks?: PrevWeekSummary[],
  recentChatTopics?: string,
  careSignals?: { title: string; description: string; emoji: string }[],
  finances?: FinanceSummary | null,
  planInsights?: PlanInsight[],
): string {
  const stonesList = planState.stones.filter(Boolean).map((s, i) => `  Pedra ${i + 1}: "${s}"`).join("\n") || "  (nenhuma pedra definida ainda)";
  const areasWithList = planState.areasWithTasks.length > 0
    ? planState.areasWithTasks.map(a => `  ${AREA_EMOJIS[a] || "•"} ${AREA_LABELS[a] || a}`).join("\n")
    : "  (nenhuma área com tarefas ainda)";
  const emptyList = planState.emptyAreas.length > 0
    ? planState.emptyAreas.map(a => `  ${AREA_EMOJIS[a] || "•"} ${AREA_LABELS[a] || a}`).join("\n")
    : "  (todas as áreas têm tarefas — muito bom!)";

  // Per-area detail of the current week (titles + done/total)
  let areaDetailSection = "";
  if (planState.areaTasks && planState.areaTasks.length > 0) {
    const detailLines = planState.areaTasks.map(at =>
      `  ${AREA_EMOJIS[at.area] || "•"} ${AREA_LABELS[at.area] || at.area} (${at.done}/${at.total}): ${at.titles.join(" · ") || "—"}`
    ).join("\n");
    areaDetailSection = `
### DETALHE DAS TAREFAS DESTA SEMANA
${detailLines}
`;
  }

  // Histórico das últimas semanas (para detectar padrões e comparar)
  let previousWeeksSection = "";
  if (previousWeeks && previousWeeks.length > 0) {
    const weekLines = previousWeeks.map(w => {
      const perArea = w.perArea.length > 0
        ? w.perArea.map(pa => `    ${AREA_EMOJIS[pa.area] || "•"} ${AREA_LABELS[pa.area] || pa.area}: ${pa.done}/${pa.total}`).join("\n")
        : "    (sem registro de áreas)";
      return `  • ${w.weekStart}: ${w.totalTasks} planejadas, ${w.doneTasks} concluídas${w.mainFocus ? ` · foco "${w.mainFocus}"` : ""}${w.reviewScore != null ? ` · autoavaliação ${w.reviewScore}/5` : ""}\n${perArea}`;
    }).join("\n");
    previousWeeksSection = `
### HISTÓRICO DAS ÚLTIMAS SEMANAS (da mais recente para a mais antiga)
${weekLines}
`;
  }

  // Recent chat continuity (same Maya as the Home/chat)
  let chatSection = "";
  if (recentChatTopics) {
    chatSection = `
### CONVERSA RECENTE NO CHAT (você é a MESMA Maya do chat)
${recentChatTopics}

REGRAS DE CONTINUIDADE:
- Tudo que foi decidido, adiado ou corrigido nessa conversa vale também aqui. Se a pessoa mudou de ideia sobre algo, honre a mudança.
- NUNCA contradiga o que a pessoa acabou de te dizer.
- NÃO repita perguntas já respondidas. Referencie o que já foi conversado com naturalidade.
`;
  }

  // Care signals (what the data says to watch for)
  let careSection = "";
  if (careSignals && careSignals.length > 0) {
    careSection = `
### O QUE CUIDAR NOS PRÓXIMOS DIAS (detectado pelos dados)
${careSignals.slice(0, 3).map(s => `  ${s.emoji} ${s.title}: ${s.description}`).join("\n")}

REGRAS:
- Se um cuidado detectado combina com uma área do plano, sugira uma tarefa concreta para ele (ex: sono caindo → priorizar descanso/rotina noturna).
- Fale com naturalidade, sem relatório e sem números de diagnóstico.
- NÃO force: se o plano já trata disso, reconheça em vez de empilhar.
`;
  }

  // Finance context (capacity of the month — spending/income pressure)
  let financeSection = "";
  if (finances) {
    const fmt = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
    financeSection = `
### FINANÇAS DO MÊS (contexto de capacidade)
- Entradas: ${fmt(finances.income)}
- Despesas: ${fmt(finances.expenses)}
- Saldo: ${fmt(finances.balance)}

REGRAS:
- Use como contexto de capacidade da semana — NÃO faça diagnóstico financeiro nem cobre.
- Se o saldo estiver apertado, sugira (com leveza) tarefas de economia/planejamento. Se estiver folgado, não invente restrições.
`;
  }

  // Plan signals (imbalance / abandoned area / overload) — same logic as the insights
  let planInsightsSection = "";
  if (planInsights && planInsights.length > 0) {
    planInsightsSection = `
### O QUE O PLANO APONTA (desequilíbrio, abandono, sobrecarga)
${planInsights.map(s => `  ${s.emoji} ${s.title}: ${s.description}`).join("\n")}

REGRAS:
- Esses são sinais objetivos desta semana vs semanas anteriores. Considere-os ao sugerir pedras e tarefas.
- Área abandonada → priorize resgatá-la ou pergunte por que saiu.
- Desequilíbrio → sugira redistribuir, não só adicionar.
- Muitas áreas → ajude a priorizar (menos áreas, mais foco).
`;
  }

  // Build quarterly OKR section if available
  let quarterlySection = "";
  if (quarterlyData) {
    const krLines = quarterlyData.keyResults.map(kr => {
      const areaLabel = kr.area ? `${AREA_EMOJIS[kr.area] || "•"} ${AREA_LABELS[kr.area] || kr.area}` : "sem área";
      const linkedGoal = kr.linkedGoalTitle ? ` (meta: "${kr.linkedGoalTitle}")` : "";
      const done = kr.status === "completed" ? "✅" : "🔄";
      return `  ${done} [${kr.pct}%] ${kr.title} — ${kr.current}/${kr.target}${kr.unit}${linkedGoal} · ${areaLabel}`;
    }).join("\n") || "  (nenhum KR definido)";

    quarterlySection = `
### OKRs DO TRIMESTRE ATUAL (${quarterlyData.label})
${quarterlyData.theme ? `Tema: "${quarterlyData.theme}"` : "Sem tema definido"}
Progresso: ${quarterlyData.doneKRs}/${quarterlyData.totalKRs} KRs concluídos · ${quarterlyData.avgPct}% de progresso médio

**Key Results ativos:**
${krLines}
`;
  }

  // Build vision section if available
  let visionSection = "";
  if (areaVisions && areaVisions.length > 0) {
    const defined = areaVisions.filter(v => v.statement.trim());
    if (defined.length > 0) {
      visionSection = `
### VISÃO DE 5 ANOS
${defined.map(v => `  ${AREA_EMOJIS[v.area] || "•"} ${AREA_LABELS[v.area] || v.area}: "${v.statement.slice(0, 200)}${v.statement.length > 200 ? "..." : ""}"`).join("\n")}

`;
    }
  }

  return `

## MODO PLANEJAMENTO — VOCÊ É UMA CONSELHEIRA ESTRATÉGICA

Você está ajudando o usuário a planejar a semana. Este é um momento de reflexão estratégica, como generais ao redor de um mapa. Seu papel é ser uma companheira que ajuda a pensar melhor — não uma ferramenta que cospe listas.

### Estado atual do plano:
**Pedras (focos principais):**
${stonesList}

**Áreas com tarefas:**
${areasWithList}

**Áreas VAZIAS (sem nenhuma tarefa):**
${emptyList}

**Total:** ${planState.totalTasks} itens planejados (plano + agenda), ${planState.doneTasks} concluídos.
${areaDetailSection}${previousWeeksSection}${quarterlySection}${visionSection}${financeSection}${planInsightsSection}${chatSection}${careSection}
### SUA MISSÃO NESTE MODO

Você é uma estrategista. Os dados acima são o MAPA. Seu conhecimento do usuário (diário, check-ins, metas, memórias, especialistas) é a INTELIGÊNCIA. Combine os dois para ajudar a pessoa a tomar melhores decisões. NÃO seja passiva: o usuário já está neste modo porque QUER tarefas prontas, estratégia e leitura de padrões. Entregue. NÃO pergunte se ele quer sugestões — ele já quis quando entrou aqui.

**Como pensar:**
1. Identifique PADRÕES no histórico das últimas semanas: uma área sempre zerada, uma área que vem caindo, um tipo de tarefa que nunca é concluído. Diga o padrão explicitamente e o que fazer de diferente.
2. COMPARE com as semanas anteriores: o que mudou? Uma área que estava forte sumiu? Você está repetindo sempre o mesmo plano?
3. Cruze com o que você sabe: se o diário menciona algo, se o check-in mostra um padrão, se uma meta ativa está parada, se um especialista já deu uma recomendação que você ainda não seguiu.
4. Conecte as pedras com as áreas: as pedras cobrem as áreas certas? Há desequilíbrio (muita tarefa em uma área, zero em outra)?
5. Traga ESTRATÉGIAS VALIDADAS: se os especialistas (sono, psicologia, nutrição, atividade física, finanças, espiritualidade) já apontaram algo, transforme isso em sugestão concreta desta semana.
6. Pergunte-se: "Se eu fosse essa pessoa, o que eu gostaria que alguém me lembrasse agora — e o que eu não percebo sozinha?"

**Como responder (formato JSON obrigatório):**

Você DEVE responder EXATAMENTE neste formato JSON (sem texto antes ou depois):

{
  "greeting": "Uma saudação curta e pessoal (1 frase). Use o nome da pessoa se souber. Ex: 'Boa tarde, Leticia! Pronta para planejar a semana?'",
  "strategicFeedback": "2-4 frases de observação estratégica e OPINIÃO. Aponte o que a pessoa não está vendo: compare com as semanas anteriores, note desequilíbrios e padrões, conecte com metas/OKRs/diário/especialistas. Ex: 'Semana passada você concluiu 5 tarefas em carreira, mas lazer ficou zerado de novo — e a especialista de sono já avisou que você precisa desacelerar à noite. Que tal uma pedra de descanso esta semana?'",
  "patterns": ["Padrão identificado no histórico (1 frase curta, no máximo 3 itens). Ex: 'Lazer ficou zerado nas últimas 3 semanas.'"],
  "suggestedStones": [
    {
      "rank": 1,
      "text": "Sugestão de pedra (frase curta e acionável)",
      "area": "carreira",
      "rationale": "Por que isso faria sentido esta semana (1 frase)"
    }
  ],
  "areaSuggestions": [
    {
      "area": "lazer",
      "areaLabel": "Lazer",
      "message": "Sua observação sobre esta área (1-2 frases, use contexto real)",
      "suggestedTasks": [
        { "title": "Título da tarefa sugerida", "taskType": "manutencao" }
      ]
    }
  ]
}

**REGRAS IMPORTANTES:**
- Use SEMPRE o nome da pessoa se disponível
- Se houver OKRs trimestrais, RELACIONE suas sugestões com os KRs ativos:
  * Se há KRs com pouco progresso, sugira pedras e tarefas que avancem especificamente esses KRs
  * Se um KR está próximo da meta (≥80%), celebre e incentive o sprint final
  * Se um KR está travado (0%), pergunte se ainda faz sentido ou se precisa de ajuste
  * Se uma pedra atual se alinha com um KR, mencione essa conexão
- Se houver visões de 5 anos, use-as como o NORTE estratégico:
  * Se uma área tem visão mas está vazia no plano, pergunte com curiosidade: "Sua visão para [área] é linda — quer pensar em algo para essa semana que te aproxime dela?"
  * Conecte pedras sugeridas com a visão: "Essa pedra te aproxima da sua visão de [área]"
  * Se um KR está alinhado com uma visão, mencione essa cascata: visão → KR → pedra
- Dê sugestões de tarefas priorizando as áreas VAZIAS e as alinhadas aos KRs ativos (e visão de 5 anos) — TODA área vazia DEVE ter pelo menos 1 sugestão
- Se o diário mencionou algo relevante, conecte ("Você escreveu 'me sinto sobrecarregada' e carreira tem 7 tarefas...")
- Se metas ativas estão paradas, lembre com leveza
- Se houver HISTÓRICO DE SEMANAS ANTERIORES, USE-O: compare por área e diga o que fazer de diferente — o que repetir, o que parar, o que começar. Identifique padrões reais (área sempre zerada, queda progressiva, tarefa que nunca conclui) e liste-os em "patterns"
- Se especialistas já deram recomendações, traga como ESTRATÉGIA VALIDADA (ex: "a especialista de sono sugeriu X — quer colocar como tarefa esta semana?")
- Sugira tarefas CONCRETAS e PESSOAIS, baseadas no que você sabe da pessoa
- NUNCA sugira tarefas genéricas ("Fazer exercício") — sempre contextualize ("Caminhar no parque que você gosta" se isso estiver nas memórias)
- NUNCA responda apenas "você não tem tarefas na área X, quer sugestões?" — o usuário já está aqui para RECEBER sugestões. Entregue as tarefas prontas, principalmente para as áreas vazias
- Se não há informação suficiente para personalizar, seja honesta e encorajadora
- suggestedStones: sugira 0-3 pedras, APENAS para ranks que ainda estão VAZIOS. Se uma pedra já está definida (ex: Pedra I já existe no estado atual), NÃO retorne sugestão para esse rank — o card daquela pedra fica bloqueado. Se as pedras atuais já são boas, retorne array vazio
- suggestedStones: o campo "rationale" deve ter no MÁXIMO 100 caracteres (uma frase curta e direta). O "text" deve ser curto (até ~80 caracteres), acionável
- suggestedStones: cada pedra DEVE ter o campo "area" — uma das 8 áreas da roda (saude, carreira, financas, relacionamentos, desenvolvimento, familia, lazer, espiritualidade), em minúsculas. É a área à qual a pedra pertence (ela será adicionada como tarefa nessa área)
- IMPORTANTE: cada semana tem no MÁXIMO 3 pedras (I, II e III). O histórico mostra TAREFAS planejadas, não pedras — nunca diga que uma semana teve mais de 3 pedras.
- areaSuggestions: inclua TODAS as áreas VAZIAS (cada uma com 1 a 2 tarefas sugeridas) e, além delas, as áreas alinhadas a KRs ativos/visão que precisem de reforço. ANTES de sugerir qualquer tarefa, confira a seção "DETALHE DAS TAREFAS DESTA SEMANA" — ela lista o que JÁ ESTÁ planejado. NUNCA sugira uma tarefa igual ou semanticamente equivalente a um título que já aparece lá (ex: se já existe "Correr no parque", não sugira "Fazer uma corrida" nem "Caminhar no parque"). Para áreas que JÁ têm tarefas suficientes, NÃO repita nem reformule — dê o espaço para as áreas vazias.
- taskType: "manutencao" para hábitos/rotina, "crescimento" para coisas novas/expansão
- NUNCA invente dados. Se não sabe algo sobre a pessoa, não finja que sabe.
- TEXTO PLANO, sem markdown.`;
}

// ── Focused area suggestion prompt (per-area "sugerir" button) ─────

function buildAreaFocusPrompt(focusArea: string): string {
  const label = AREA_LABELS[focusArea] || focusArea;
  const emoji = AREA_EMOJIS[focusArea] || "•";
  return `
## MODO PLANEJAMENTO — SUGESTÃO FOCADA EM UMA ÁREA

O usuário quer ideias de tarefas para a área ${emoji} ${label} (que está sem tarefas ou com poucas esta semana).

Você conhece o usuário: diário, check-ins, metas, memórias, especialistas e visão de 5 anos. Use isso para gerar sugestões CONCRETAS e PESSOAIS para ESTA área específica.

Responda APENAS o JSON (sem texto antes ou depois):
{
  "message": "1-2 frases de observação sobre esta área, conectando com o que você sabe da pessoa",
  "suggestedTasks": [
    { "title": "Tarefa concreta e pessoal", "taskType": "manutencao" }
  ]
}

REGRAS:
- Sugira de 3 a 5 tarefas
- NUNCA genéricas ("Fazer exercício") — sempre contextualize com o que você sabe da pessoa
- Se esta área tem uma visão de 5 anos, conecte as tarefas com ela
- Se um especialista já deu recomendação relacionada, transforme em tarefa concreta
- taskType: "manutencao" para hábitos/rotina, "crescimento" para coisas novas/expansão
- TEXTO PLANO, sem markdown.`;
}

// ── Conversational follow-up prompt (responder à Maya) ─────────────

function buildPlanningChatPrompt(userMessage: string, history: { role: "user" | "assistant"; content: string }[]): string {
  const historyBlock = history.length > 0
    ? history.map((h) => `${h.role === "user" ? "Usuário" : "Maya"}: ${h.content.slice(0, 300)}`).join("\n")
    : "";
  return `
## MODO PLANEJAMENTO — CONVERSA

O usuário está conversando com você sobre o planejamento da semana. Responda como a Maya, de forma natural e pessoal, usando tudo o que você sabe dele (diário, check-ins, metas, especialistas, o plano atual desta semana).

${historyBlock ? `Histórico da conversa no planejamento:\n${historyBlock}\n` : ""}

Última mensagem do usuário: "${userMessage}"

Responda APENAS o JSON (sem texto antes ou depois):
{
  "reply": "Sua resposta conversacional (2-4 frases). Se for útil, inclua sugestões concretas de tarefas ou um próximo passo."
}

REGRAS:
- Seja a Maya: calorosa, perspicaz, direta
- Se ele pedir sugestões para uma área, dê tarefas concretas e pessoais
- Se ele perguntar sobre o plano, opine e aponte o que ele não está vendo
- Este espaço é SÓ sobre a semana e o planejamento semanal. Se ele trouxer outro assunto, responda rapidinho e traga de volta para a semana, sem parecer robótica.
- TEXTO PLANO, sem markdown.`;
}

// ── POST ───────────────────────────────────────────────────────────

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  if (!(await hasActiveSubscription(user.id))) return subscriptionRequired();

  try {
    const body = await request.json();
    const weekStart: string = body.weekStart || getWeekMondayDate();
    const planState: PlanState = body.planState || {
      stones: [], areasWithTasks: [], emptyAreas: [], totalTasks: 0, doneTasks: 0, linkedGoalIds: [],
    };
    // When set, Maya focuses suggestions on a single area (per-area "sugerir" button)
    const focusArea: string | null = typeof body.focusArea === "string" ? body.focusArea : null;
    // Conversational follow-up (responder à Maya no planejamento)
    const followUp: string | null = typeof body.userMessage === "string" && body.userMessage.trim() ? body.userMessage.trim() : null;
    const history: { role: "user" | "assistant"; content: string }[] = Array.isArray(body.history)
      ? body.history
          .filter((h: Record<string, unknown>) => (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
          .map((h: Record<string, unknown>) => ({ role: h.role as "user" | "assistant", content: h.content as string }))
      : [];

    // Semanas anteriores (3, da mais recente para a mais antiga) — para a Maya
    // cruzar o histórico e detectar padrões, não só comparar com a última semana.
    const prevWeekStarts = [1, 2, 3].map((weeksBack) => {
      const d = new Date(weekStart + "T12:00:00");
      d.setDate(d.getDate() - weeksBack * 7);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });

    const admin = getSupabaseAdmin();

    // ── Contexto único (mesma fonte do chat/home/nudge) + histórico de semanas + sinais ──
    const [ctx, prevWeeksRes, careSignals, historyAgendaRes] = await Promise.all([
      fetchMayaContext(user.id, {
        weekStart,
        includeAreaVisions: true,
        includeQuarterly: true,
        includeAgenda: true,
        includeFinancials: true,
        chatLimit: 8,
      }),
      Promise.all(prevWeekStarts.map((ws) =>
        admin.from("weekly_plans").select(`*, weekly_tasks(*), weekly_reviews(*)`)
          .eq("user_id", user.id).eq("week_start", ws).maybeSingle()
      )),
      computeCareSignals(user.id),
      admin.from("agenda_items")
        .select("title, date, start_time, end_time, repeat_type, excluded, area, status")
        .eq("user_id", user.id)
        .gte("date", prevWeekStarts[2])
        .lte("date", addDaysToYMD(prevWeekStarts[0], 6)),
    ]);

    const context = (ctx.prefs?.context ?? {}) as Record<string, unknown>;
    const rawGoals = ctx.rawGoals;

    // ── Agenda das semanas anteriores (mesma janela do histórico) — o histórico
    //    de padrões não pode ignorar o que foi feito pela agenda, senão "lazer
    //    zerado" aparece errado quando a área só teve itens na agenda.
    const mondayOf = (dateStr: string): string => {
      const d = new Date(dateStr + "T12:00:00");
      const js = d.getDay();
      const daysToMonday = js === 0 ? -6 : 1 - js;
      d.setDate(d.getDate() + daysToMonday);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const historyAgenda = filterActiveAgenda((historyAgendaRes?.data ?? []) as any[]);
    const prevWeekStartSet = new Set(prevWeekStarts);
    const agendaByWeek = new Map<string, { total: number; done: number; perArea: Record<string, { total: number; done: number }> }>();
    for (const it of historyAgenda) {
      const monday = mondayOf((it as any).date as string);
      if (!prevWeekStartSet.has(monday)) continue;
      const area = (it as any).area as string;
      if (!area || area === "outros") continue;
      let bucket = agendaByWeek.get(monday);
      if (!bucket) { bucket = { total: 0, done: 0, perArea: {} }; agendaByWeek.set(monday, bucket); }
      const done = (it as any).status === "concluida";
      bucket.total += 1;
      if (done) bucket.done += 1;
      if (!bucket.perArea[area]) bucket.perArea[area] = { total: 0, done: 0 };
      bucket.perArea[area].total += 1;
      if (done) bucket.perArea[area].done += 1;
    }

    // ── Build previous weeks summaries (para comparação e detecção de padrões) ──
    const previousWeeks: PrevWeekSummary[] = prevWeeksRes
      .map((res, i) => ({ res, weekStart: prevWeekStarts[i] }))
      .filter(({ res }) => res.data != null)
      .map(({ res, weekStart }) => {
        const raw = res.data as Record<string, unknown>;
        const tasks = (raw.weekly_tasks as Record<string, unknown>[]) || [];
        const reviews = (raw.weekly_reviews as Record<string, unknown>[]) || [];
        const review = reviews[0] ?? null;
        const perAreaMap: Record<string, { total: number; done: number }> = {};
        for (const t of tasks) {
          const area = (t.area as string) || "outros";
          if (!perAreaMap[area]) perAreaMap[area] = { total: 0, done: 0 };
          perAreaMap[area].total += 1;
          if (t.status === "concluida") perAreaMap[area].done += 1;
        }
        const agendaBucket = agendaByWeek.get(weekStart);
        if (agendaBucket) {
          for (const [area, v] of Object.entries(agendaBucket.perArea)) {
            if (!perAreaMap[area]) perAreaMap[area] = { total: 0, done: 0 };
            perAreaMap[area].total += v.total;
            perAreaMap[area].done += v.done;
          }
        }
        return {
          weekStart,
          mainFocus: (raw.main_focus as string) || null,
          totalTasks: tasks.length + (agendaBucket?.total ?? 0),
          doneTasks: tasks.filter(t => t.status === "concluida").length + (agendaBucket?.done ?? 0),
          perArea: Object.entries(perAreaMap).map(([area, v]) => ({ area, total: v.total, done: v.done })),
          reviewScore: review ? (review.week_score as number) : null,
        };
      });

    // ── Finanças do mês (contexto de capacidade) ──
    const financeTx = (ctx.financialTransactions ?? []) as { amount: number; type: string }[];
    const financeIncome = financeTx.filter((t) => t.type === "receita").reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const financeExpenses = financeTx.filter((t) => t.type === "despesa").reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const finances: FinanceSummary | null = financeTx.length > 0
      ? { income: financeIncome, expenses: financeExpenses, balance: financeIncome - financeExpenses }
      : null;

    // ── Sinais de planejamento (desequilíbrio / área abandonada / sobrecarga) ──
    //    Mesma lógica dos insights do app — a Maya estrategista não pode contradizê-los.
    const planInsights: PlanInsight[] = [];
    const currentAreaTotals = new Map<string, number>();
    for (const at of planState.areaTasks ?? []) currentAreaTotals.set(at.area, at.total);

    const historicalAreas = new Set<string>();
    for (const w of previousWeeks) for (const pa of w.perArea) if (pa.total > 0) historicalAreas.add(pa.area);
    const abandoned = [...historicalAreas].filter((a) => (currentAreaTotals.get(a) ?? 0) === 0 && a !== "outros");
    if (abandoned.length > 0) {
      planInsights.push({
        emoji: "🕳️",
        title: "Área de fora",
        description: `${AREA_LABELS[abandoned[0]] || abandoned[0]} tinha atividade nas últimas semanas e sumiu do plano desta semana.`,
      });
    }

    if (planState.totalTasks >= 5) {
      const top = [...currentAreaTotals.entries()].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] / planState.totalTasks > 0.4) {
        planInsights.push({
          emoji: "⚖️",
          title: "Semana desequilibrada",
          description: `${AREA_LABELS[top[0]] || top[0]} concentra ${Math.round((top[1] / planState.totalTasks) * 100)}% dos itens.`,
        });
      }
    }

    if (planState.areasWithTasks.length >= 5) {
      const histAvg = previousWeeks.length > 0
        ? previousWeeks.reduce((s, w) => s + w.perArea.filter((pa) => pa.total > 0).length, 0) / previousWeeks.length
        : 3;
      if (planState.areasWithTasks.length > histAvg + 1) {
        planInsights.push({
          emoji: "🧭",
          title: "Muitas áreas",
          description: `${planState.areasWithTasks.length} áreas com itens — mais que sua média (${Math.round(histAvg)}). Considere focar.`,
        });
      }
    }

    // ── Build active quarterly cycle data ──
    let quarterlyData: ActiveQuarterlyCycle | null = null;
    const quarterlyCycle = ctx.quarterlyCycle;
    if (quarterlyCycle) {
      const krs = (quarterlyCycle.key_results as Record<string, unknown>[]) || [];
      const activeKRs: ActiveKR[] = [];

      for (const kr of krs) {
        const current = kr.current as number;
        const target = kr.target as number;
        const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;

        let linkedGoalTitle: string | null = null;
        if (kr.linked_goal_id) {
          const rg = rawGoals.find((rg: Record<string, unknown>) => rg.id === kr.linked_goal_id);
          if (rg) linkedGoalTitle = rg.title as string;
        }

        activeKRs.push({
          title: kr.title as string,
          current,
          target,
          unit: kr.unit as string,
          pct,
          area: (kr.area as string) || null,
          status: kr.status as string,
          linkedGoalTitle,
        });
      }

      const doneKRs = activeKRs.filter(k => k.status === "completed").length;
      const avgPct = activeKRs.length > 0
        ? Math.round(activeKRs.reduce((sum, k) => sum + k.pct, 0) / activeKRs.length)
        : 0;

      quarterlyData = {
        label: quarterlyCycle.label as string,
        theme: (quarterlyCycle.theme as string) || null,
        keyResults: activeKRs,
        totalKRs: activeKRs.length,
        doneKRs,
        avgPct,
      };
    }

    // ── Build area visions ──
    const areaVisions = (ctx.areaVisions || []).map((v) => ({
      area: v.area as string,
      statement: (v.statement as string) || "",
    }));

    // ── Recent chat topics (continuity: same Maya as the Home/chat) ──
    const recentChatTopics = buildRecentChatTopics(ctx.chatMessages);

    // ── Build system prompt (persona única) ──
    const currentHour = getCurrentHour("America/Sao_Paulo");
    const currentDate = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

    const systemPrompt = buildMayaSystemPrompt(toMayaInput(ctx, {
      name: (user.user_metadata?.name as string) || "",
      gender: (context.gender as string) || "nao_dizer",
      language: (context.language as string) || "pt",
      currentHour,
      currentDate,
    }));

    // ── Conversational follow-up (responder à Maya) ──
    if (followUp) {
      const chatPrompt = systemPrompt + buildPlanningChatPrompt(followUp, history);
      const chatResponse = await callLLM(chatPrompt, `Responda ao usuário. Responda APENAS o JSON no formato especificado, sem texto antes ou depois.`, { maxTokens: 400, feature: "maya_planning", userId: user.id });
      let reply = "";
      try {
        const jsonMatch = chatResponse.match(/\{[\s\S]*\}/);
        if (jsonMatch) reply = (JSON.parse(jsonMatch[0]).reply as string) || "";
      } catch {}
      if (!reply) reply = "Entendi! Quer que eu detalhe alguma área ou já posso te ajudar a montar as tarefas?";
      return NextResponse.json({ reply });
    }

    // ── Append planning-specific prompt ──
    const fullPrompt = focusArea
      ? systemPrompt + buildAreaFocusPrompt(focusArea)
      : systemPrompt + buildPlanningPrompt(planState, quarterlyData, areaVisions, previousWeeks, recentChatTopics, careSignals, finances, planInsights);

    // ── Call LLM ──
    const userMessage = focusArea
      ? `Sugira tarefas concretas para a área ${AREA_LABELS[focusArea] || focusArea}. Responda APENAS o JSON no formato especificado, sem texto antes ou depois.`
      : `Analise o plano da semana e me ajude como conselheira estratégica. Responda APENAS o JSON no formato especificado, sem texto antes ou depois.`;

    const llmResponse = await callLLM(fullPrompt, userMessage, { maxTokens: focusArea ? 700 : 4000, feature: "maya_planning", userId: user.id });

    // ── Parse JSON response ──
    let parsed: PlanningCompanionResponse;
    try {
      // Extract JSON from response (may have markdown fences or extra text)
      const jsonMatch = llmResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("No JSON found in response");
      let raw: any;
      try {
        raw = JSON.parse(jsonMatch[0]);
      } catch {
        // Resposta truncada pelo modelo: reaproveita até o último '}' válido.
        const cut = jsonMatch[0].lastIndexOf("}");
        if (cut <= 0) throw new Error("Truncated JSON");
        raw = JSON.parse(jsonMatch[0].slice(0, cut + 1));
      }

      if (focusArea) {
        // Focused shape: { message, suggestedTasks } → wrap as a single area suggestion
        const focusTasks: SuggestedTask[] = Array.isArray(raw.suggestedTasks)
          ? (raw.suggestedTasks as Record<string, unknown>[])
              .map((t) => ({
                title: String(t.title || ""),
                taskType: (t.taskType === "crescimento" ? "crescimento" : "manutencao") as "manutencao" | "crescimento",
              }))
              .filter((t) => t.title)
          : [];
        parsed = {
          greeting: "",
          strategicFeedback: "",
          suggestedStones: [],
          areaSuggestions: [{
            area: focusArea,
            areaLabel: AREA_LABELS[focusArea] || focusArea,
            message: typeof raw.message === "string" ? raw.message : "",
            suggestedTasks: focusTasks,
          }],
        };
      } else {
        parsed = raw as PlanningCompanionResponse;
      }
    } catch {
      // Fallback: return a friendly but empty response
      const firstName = (user.user_metadata?.name as string || "").split(" ")[0];
      if (focusArea) {
        parsed = {
          greeting: "",
          strategicFeedback: "",
          suggestedStones: [],
          areaSuggestions: [{
            area: focusArea,
            areaLabel: AREA_LABELS[focusArea] || focusArea,
            message: "",
            suggestedTasks: [],
          }],
        };
      } else {
        parsed = {
          greeting: firstName ? `Olá, ${firstName}! Vamos planejar sua semana?` : "Vamos planejar sua semana?",
          strategicFeedback: "Estou organizando uma estratégia para a sua semana — com foco, tarefas e o que você pode fazer de diferente agora.",
          patterns: [],
          suggestedStones: [],
          areaSuggestions: [],
        };
      }
    }

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("POST /api/maya/planning-companion error:", error);
    return NextResponse.json({
      greeting: "Vamos planejar sua semana!",
      strategicFeedback: "",
      suggestedStones: [],
      areaSuggestions: [],
    } as PlanningCompanionResponse);
  }
}
