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
    .select("date, type, amount")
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

  let receitasAcumuladas = 0;
  let despesasAcumuladas = 0;
  for (const t of (allData ?? [])) {
    const amount = Number(t.amount) || 0;
    if (t.type === "receita") receitasAcumuladas += amount;
    else despesasAcumuladas += amount;
  }

  // A linha de "entradas" do gráfico de tendência mostra apenas a receita real
  // de cada mês — a sobra não entra nela, senão o mesmo valor aparece no mês em
  // que foi recebido e de novo nos meses seguintes (acúmulo que distorce o gráfico).
  const months = Array.from(totals.entries()).map(([month, v]) => ({
    month,
    receitas: v.receitas,
    despesas: v.despesas,
  }));

  return NextResponse.json({ months, saldo_acumulado: receitasAcumuladas - despesasAcumuladas });
}
