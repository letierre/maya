import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

function pad2(n: number): string { return String(n).padStart(2, "0"); }
function toYMD(d: Date): string { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

// Desloca uma data YYYY-MM-DD por N dias (pode ser negativo).
function shiftDays(ymd: string, days: number): string {
  const d = new Date(ymd + "T12:00:00");
  d.setDate(d.getDate() + days);
  return toYMD(d);
}

// Nº de meses distintos entre duas datas YYYY-MM-DD (inclusivo) — usado para "média/mês".
function monthsBetween(from: string, to: string): number {
  const [y1, m1] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  return Math.max((y2 - y1) * 12 + (m2 - m1) + 1, 1);
}

// Lista de YYYY-MM entre duas datas (inclusivo), em ordem crescente.
function monthKeys(from: string, to: string): string[] {
  const [y1, m1] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  const out: string[] = [];
  let y = y1, m = m1;
  while (y < y2 || (y === y2 && m <= m2)) {
    out.push(`${y}-${pad2(m)}`);
    m++;
    if (m > 12) { m = 1; y++; }
    if (out.length > 120) break; // guarda contra intervalos absurdos
  }
  return out;
}

// GET /api/financas/report?from=YYYY-MM-DD&to=YYYY-MM-DD[&prevFrom=&prevTo=]
// Consolidado do período + comparação com o período anterior. Por padrão o
// período anterior é uma janela de igual duração encostada em `from`; o cliente
// pode passar prevFrom/prevTo explícitos (ex.: "este mês" compara contra o mês
// calendário anterior completo). Retorna totais (receitas/despesas/saldo),
// despesas por categoria (com série mensal) e o mapa de despesas por categoria
// do período anterior.
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  if (!re.test(from) || !re.test(to) || from > to) {
    return NextResponse.json({ error: "from/to inválidos (esperado YYYY-MM-DD, from ≤ to)" }, { status: 400 });
  }

  // Período anterior: por padrão, janela de mesma duração encostada em `from`.
  // O cliente pode passar prevFrom/prevTo explícitos (ex.: "este mês" compara
  // contra o mês calendário anterior completo, não uma janela parcial).
  const lenDays = Math.round((new Date(to + "T12:00:00").getTime() - new Date(from + "T12:00:00").getTime()) / 86400000) + 1;
  let prevTo = shiftDays(from, -1);
  let prevFrom = shiftDays(from, -lenDays);
  const qPrevFrom = sp.get("prevFrom") ?? "";
  const qPrevTo = sp.get("prevTo") ?? "";
  if (qPrevFrom && qPrevTo && re.test(qPrevFrom) && re.test(qPrevTo) && qPrevFrom <= qPrevTo && qPrevTo < from) {
    prevFrom = qPrevFrom;
    prevTo = qPrevTo;
  }

  const { data: rows, error } = await supabase
    .from("financial_transactions")
    .select("date, type, category, amount")
    .eq("user_id", user.id)
    .gte("date", prevFrom)
    .lte("date", to)
    .order("date", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const keys = monthKeys(from, to);
  const monthsSpan = monthsBetween(from, to);

  let receitas = 0, despesas = 0;
  let prevReceitas = 0, prevDespesas = 0;
  const byCat = new Map<string, { total: number; months: Map<string, number> }>();
  const prevByCat = new Map<string, number>();

  for (const t of (rows ?? [])) {
    const date = t.date as string;
    const amount = Number(t.amount) || 0;
    if (t.type === "receita") {
      if (date >= from && date <= to) receitas += amount;
      else prevReceitas += amount;
      continue;
    }
    // despesa
    const cat = (t.category as string) || "outros";
    if (date >= from && date <= to) {
      despesas += amount;
      const entry = byCat.get(cat) ?? { total: 0, months: new Map() };
      entry.total += amount;
      const ym = date.slice(0, 7);
      entry.months.set(ym, (entry.months.get(ym) ?? 0) + amount);
      byCat.set(cat, entry);
    } else {
      prevDespesas += amount;
      prevByCat.set(cat, (prevByCat.get(cat) ?? 0) + amount);
    }
  }

  // Séries mensais completas (com zeros) por categoria, ordenadas por total desc.
  const categories = [...byCat.entries()]
    .map(([category, v]) => ({
      category,
      total: Math.round(v.total * 100) / 100,
      months: keys.map((m) => ({ month: m, total: Math.round((v.months.get(m) ?? 0) * 100) / 100 })),
    }))
    .sort((a, b) => b.total - a.total);

  const prevByCategory: Record<string, number> = {};
  for (const [cat, total] of prevByCat) prevByCategory[cat] = Math.round(total * 100) / 100;

  // Sobra que veio de antes do período (saldo acumulado até `from`): entra no
  // "saldo acumulado" exibido no Relatórios, para o usuário não parecer que só
  // gastou quando a sobra anterior bancou as despesas do período.
  const { data: priorData, error: priorError } = await supabase
    .from("financial_transactions")
    .select("type, amount")
    .eq("user_id", user.id)
    .lt("date", from);

  if (priorError) return NextResponse.json({ error: priorError.message }, { status: 500 });

  let sobraAnterior = 0;
  for (const t of (priorData ?? [])) {
    const amount = Number(t.amount) || 0;
    sobraAnterior += t.type === "receita" ? amount : -amount;
  }

  return NextResponse.json({
    from,
    to,
    prevFrom,
    prevTo,
    monthsSpan,
    monthKeys: keys,
    receitas: Math.round(receitas * 100) / 100,
    despesas: Math.round(despesas * 100) / 100,
    saldo: Math.round((receitas - despesas) * 100) / 100,
    prevReceitas: Math.round(prevReceitas * 100) / 100,
    prevDespesas: Math.round(prevDespesas * 100) / 100,
    prevSaldo: Math.round((prevReceitas - prevDespesas) * 100) / 100,
    sobraAnterior: Math.round(sobraAnterior * 100) / 100,
    categories,
    prevByCategory,
  });
}
