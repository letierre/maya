import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { addMonths } from "@/lib/financas-budget";

// Agregado de receitas/despesas por mês para o gráfico de tendência.
// Retorna 6 meses (o mês âncora + 5 anteriores), ordem crescente.
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const anchor = req.nextUrl.searchParams.get("month") ?? new Date().toISOString().slice(0, 7);

  // Intervalo [anchor-5, anchor+1) — limite superior exclusivo evita calcular o
  // último dia do mês (sem comparação de data crua).
  const start = `${addMonths(anchor, -5)}-01`;
  const endExclusive = `${addMonths(anchor, 1)}-01`;

  const { data, error } = await supabase
    .from("financial_transactions")
    .select("date, type, amount, category")
    .eq("user_id", user.id)
    .gte("date", start)
    .lt("date", endExclusive);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const totals = new Map<string, { receitas: number; despesas: number }>();
  for (let i = 5; i >= 0; i--) {
    totals.set(addMonths(anchor, -i), { receitas: 0, despesas: 0 });
  }

  for (const t of (data ?? [])) {
    const ym = (t.date as string).slice(0, 7);
    const bucket = totals.get(ym);
    if (!bucket) continue;
    const amount = Number(t.amount) || 0;
    if (t.type === "receita") bucket.receitas += amount;
    else bucket.despesas += amount;
  }

  // Saldo acumulado: receitas − despesas de TODOS os lançamentos até o fim do
  // mês âncora. É o "dinheiro disponível" que rola de um mês para o outro
  // (a sobra de novembro entra em dezembro).
  const { data: allData, error: allError } = await supabase
    .from("financial_transactions")
    .select("date, type, amount")
    .eq("user_id", user.id)
    .lt("date", endExclusive);

  if (allError) return NextResponse.json({ error: allError.message }, { status: 500 });

  let saldoInicial = 0;
  let receitasAcumuladas = 0;
  let despesasAcumuladas = 0;
  for (const t of (allData ?? [])) {
    const amount = Number(t.amount) || 0;
    const signed = t.type === "receita" ? amount : -amount;
    if ((t.date as string) < start) saldoInicial += signed;
    if (t.type === "receita") receitasAcumuladas += amount;
    else despesasAcumuladas += amount;
  }

  // Linha de saldo (estoque): quanto o usuário tinha ao fim de cada mês. É uma
  // série própria — não entra na linha de entradas, que mostra só a receita real
  // do mês (senão a sobra apareceria duas vezes, inflando o gráfico).
  let running = saldoInicial;
  const months = Array.from(totals.entries()).map(([month, v]) => {
    // Total líquido: entrada do mês + sobra (saldo) do mês anterior.
    const disponivel = v.receitas + running;
    running += v.receitas - v.despesas;
    return {
      month,
      receitas: v.receitas,
      despesas: v.despesas,
      saldo: Math.round(running * 100) / 100,
      disponivel: Math.round(disponivel * 100) / 100,
    };
  });

  // Projeção dos próximos 3 meses: média simples por categoria dos últimos
  // 5 meses (ou quantos houver), a partir do saldo atual.
  const projStart = `${addMonths(anchor, -4)}-01`;
  const projCats = new Map<string, { type: string; total: number }>();
  const projMonths = new Set<string>();
  for (const t of (data ?? [])) {
    if ((t.date as string) < projStart) continue;
    projMonths.add((t.date as string).slice(0, 7));
    const key = `${t.type}|${t.category ?? ""}`;
    const cur = projCats.get(key) ?? { type: t.type as string, total: 0 };
    cur.total += Number(t.amount) || 0;
    projCats.set(key, cur);
  }
  const denom = projMonths.size;
  const saldoBase = receitasAcumuladas - despesasAcumuladas;
  const projection: { month: string; receitas: number; despesas: number; saldo: number; disponivel: number }[] = [];
  if (denom > 0) {
    let receitaProj = 0;
    let despesaProj = 0;
    for (const c of projCats.values()) {
      const avg = c.total / denom;
      if (c.type === "receita") receitaProj += avg;
      else despesaProj += avg;
    }
    let projSaldo = saldoBase;
    for (let k = 1; k <= 3; k++) {
      const disponivel = receitaProj + projSaldo;
      projSaldo += receitaProj - despesaProj;
      projection.push({
        month: addMonths(anchor, k),
        receitas: Math.round(receitaProj * 100) / 100,
        despesas: Math.round(despesaProj * 100) / 100,
        saldo: Math.round(projSaldo * 100) / 100,
        disponivel: Math.round(disponivel * 100) / 100,
      });
    }
  }

  return NextResponse.json({ months, saldo_acumulado: saldoBase, projection });
}
