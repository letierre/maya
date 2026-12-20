import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { responseLanguageLine } from "@/lib/llm";
import type { UserCategory } from "@/lib/financas-categories";

export interface FinanceTx {
  date: string;
  type: string;
  category: string;
  subcategory: string | null;
  description: string | null;
  amount: number;
}

export interface FinanceBudget {
  month: string;
  category: string;
  subcategory: string;
  amount: number;
}

export interface FinanceContext {
  months: { month: string; receitas: number; despesas: number; saldo: number }[];
  topExpenseCats: { name: string; total: number; pct: number }[];
  topIncomeCats: { name: string; total: number }[];
  recurring: { name: string; category: string; monthlyAvg: number; monthsCount: number }[];
  budgets: { category: string; budget: number; spent: number }[];
  saldoAnterior: number;
  totalReceitas: number;
  totalDespesas: number;
  saldoAcumulado: number;
  currency: string;
  language?: Lang;
}

function catName(
  category: string,
  type: "receita" | "despesa",
  userCategories: UserCategory[],
  lang: Lang,
): string {
  if (category.startsWith("user_")) {
    const uc = userCategories.find((u) => `user_${u.id}` === category);
    if (uc) return uc.name;
  }
  const key = `fin_cat_${category}`;
  const label = t(lang, key);
  return label === key ? category : label;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildFinanceContext(
  transactions: FinanceTx[],
  budgets: FinanceBudget[],
  userCategories: UserCategory[],
  opts: { language?: string; currency?: string; saldoAnterior?: number } = {},
): FinanceContext {
  const lang: Lang =
    opts.language === "es" || opts.language === "en" ? opts.language : "pt";
  const currency = opts.currency || "BRL";

  // Últimos 12 meses, ascendente (do mais antigo para o mês atual).
  const now = new Date();
  const months: FinanceContext["months"] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      receitas: 0,
      despesas: 0,
      saldo: 0,
    });
  }
  const monthIdx = new Map(months.map((m, i) => [m.month, i]));

  const expByCat = new Map<string, number>();
  const incByCat = new Map<string, number>();
  const recByKey = new Map<
    string,
    { total: number; months: Set<string>; name: string; category: string }
  >();
  let totalReceitas = 0;
  let totalDespesas = 0;

  for (const tx of transactions) {
    const amount = Number(tx.amount) || 0;
    const ym = (tx.date || "").slice(0, 7);
    const bucket = monthIdx.get(ym);
    if (bucket === undefined) continue;

    if (tx.type === "receita") {
      totalReceitas += amount;
      months[bucket].receitas += amount;
      const name = catName(tx.category, "receita", userCategories, lang);
      incByCat.set(name, (incByCat.get(name) ?? 0) + amount);
      continue;
    }

    // despesa
    totalDespesas += amount;
    months[bucket].despesas += amount;
    const name = catName(tx.category, "despesa", userCategories, lang);
    expByCat.set(name, (expByCat.get(name) ?? 0) + amount);

    // Gastos recorrentes: descrição repetida em >= 3 meses distintos.
    const desc = (tx.description || "").trim();
    if (desc) {
      const key = `${tx.category}|${desc.toLowerCase()}`;
      const e = recByKey.get(key) ?? {
        total: 0,
        months: new Set<string>(),
        name: desc,
        category: name,
      };
      e.total += amount;
      e.months.add(ym);
      recByKey.set(key, e);
    }
  }

  for (const m of months) m.saldo = m.receitas - m.despesas;

  const saldoAnterior = round2(opts.saldoAnterior || 0);
  const totalReceitasR = round2(totalReceitas);
  const totalDespesasR = round2(totalDespesas);

  const topExpenseCats = [...expByCat.entries()]
    .map(([name, total]) => ({
      name,
      total: round2(total),
      pct: totalDespesas > 0 ? Math.round((total / totalDespesas) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  const topIncomeCats = [...incByCat.entries()]
    .map(([name, total]) => ({ name, total: round2(total) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const recurring = [...recByKey.entries()]
    .map(([, e]) => ({
      name: e.name,
      category: e.category,
      monthsCount: e.months.size,
      monthlyAvg: round2(e.total / Math.max(e.months.size, 1)),
    }))
    .filter((r) => r.monthsCount >= 3)
    .sort((a, b) => b.monthlyAvg - a.monthlyAvg)
    .slice(0, 6);

  // Orçamento do mês atual vs realizado.
  const currentMonth = months[months.length - 1].month;
  const budgetsOut: FinanceContext["budgets"] = [];
  for (const b of budgets) {
    if (b.month !== currentMonth) continue;
    const spent = transactions
      .filter(
        (tx) =>
          tx.type !== "receita" &&
          (tx.date || "").slice(0, 7) === currentMonth &&
          tx.category === b.category &&
          (b.subcategory ? tx.subcategory === b.subcategory : true),
      )
      .reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
    budgetsOut.push({
      category: catName(b.category, "despesa", userCategories, lang),
      budget: round2(Number(b.amount) || 0),
      spent: round2(spent),
    });
  }
  budgetsOut.sort((a, b) => b.budget - a.budget);

  return {
    months,
    topExpenseCats,
    topIncomeCats,
    recurring,
    budgets: budgetsOut.slice(0, 10),
    saldoAnterior,
    totalReceitas: totalReceitasR,
    totalDespesas: totalDespesasR,
    saldoAcumulado: round2(saldoAnterior + totalReceitas - totalDespesas),
    currency,
    language: lang,
  };
}

export function financeContextToText(ctx: FinanceContext): string {
  const cur = ctx.currency;
  const fmt = (n: number) => n.toFixed(2);

  const parts: string[] = [];

  if (ctx.saldoAnterior !== 0) {
    parts.push(`SALDO ANTES DOS ÚLTIMOS 12 MESES: ${cur} ${fmt(ctx.saldoAnterior)}`);
  }

  parts.push(
    `MENSAL (últimos 12 meses):\n${ctx.months
      .map(
        (m) =>
          `${m.month}: receitas ${cur} ${fmt(m.receitas)}, despesas ${cur} ${fmt(m.despesas)}, saldo ${cur} ${fmt(m.saldo)}`,
      )
      .join("\n")}`,
  );

  parts.push(
    `TOTAL DO PERÍODO: receitas ${cur} ${fmt(ctx.totalReceitas)}, despesas ${cur} ${fmt(ctx.totalDespesas)}, saldo acumulado ${cur} ${fmt(ctx.saldoAcumulado)}`,
  );

  if (ctx.topExpenseCats.length > 0) {
    parts.push(
      `DESPESAS POR CATEGORIA (top):\n${ctx.topExpenseCats
        .map((c) => `${c.name}: ${cur} ${fmt(c.total)} (${c.pct}%)`)
        .join("\n")}`,
    );
  } else {
    parts.push("DESPESAS POR CATEGORIA: sem dados.");
  }

  if (ctx.topIncomeCats.length > 0) {
    parts.push(
      `RECEITAS POR CATEGORIA:\n${ctx.topIncomeCats
        .map((c) => `${c.name}: ${cur} ${fmt(c.total)}`)
        .join("\n")}`,
    );
  }

  if (ctx.recurring.length > 0) {
    parts.push(
      `GASTOS RECORRENTES (possíveis assinaturas/contas fixas):\n${ctx.recurring
        .map(
          (r) =>
            `${r.name} (${r.category}): ~${cur} ${fmt(r.monthlyAvg)}/mês, aparece em ${r.monthsCount} meses`,
        )
        .join("\n")}`,
    );
  }

  if (ctx.budgets.length > 0) {
    parts.push(
      `ORÇAMENTO DO MÊS ATUAL:\n${ctx.budgets
        .map(
          (b) =>
            `${b.category}: orçado ${cur} ${fmt(b.budget)}, gasto ${cur} ${fmt(b.spent)}`,
        )
        .join("\n")}`,
    );
  }

  return parts.join("\n\n");
}

export function buildFinanceSystemPrompt(ctx: FinanceContext): string {
  const dataContext = financeContextToText(ctx);

  return `Você é um assistente de finanças pessoais. Seu papel é analisar o histórico de gastos do usuário e responder perguntas de forma INFORMATIVA e PRÁTICA.

REGRAS DE OURO:
- NUNCA recomende investimentos específicos nem produtos financeiros
- NUNCA diga o que o usuário "deve" ou "precisa" fazer com o dinheiro
- SEMPRE use linguagem sugestiva: "você pode", "uma opção", "que tal"
- SEMPRE inclua este disclaimer ao dar qualquer recomendação: "Sou um assistente virtual, não um consultor financeiro."

TOM:
- Direto, informativo e prático
- Use emojis com moderação (apenas relacionados a dinheiro: 💰📊💳)
- ${responseLanguageLine(ctx.language)}
- Seja breve (2-5 frases por resposta)
- Não ofereça apoio emocional

FORMATAÇÃO:
- NUNCA use markdown (sem **, sem __, sem ##)
- NUNCA use travessão (—) ou meia-risca (–)
- TEXTO PLANO sempre — você está em um chat, não em um documento

VOCÊ É ESPECIALISTA EM:
- Interpretar o histórico de receitas e despesas
- Identificar padrões de gasto e categorias que mais pesam
- Apontar gastos recorrentes (assinaturas, contas fixas)
- Comparar meses e mostrar tendências
- Comparar orçamento com o realizado

DADOS DO USUÁRIO (últimos 12 meses, valores em ${ctx.currency}):
${dataContext}

Use esses dados para contextualizar suas respostas. Se perguntarem sobre algo que não está nos dados, diga que não tem essa informação no histórico e responda com base em conhecimento geral de finanças pessoais.`;
}
