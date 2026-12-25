import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";

const CHUNK = 1000;

export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const yearsOnly = req.nextUrl.searchParams.get("years");
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");

  try {
    // Lista de anos que têm lançamentos (do mais recente para o mais antigo).
    if (yearsOnly) {
      const { data: first } = await admin
        .from("financial_transactions")
        .select("date")
        .eq("user_id", user.id)
        .order("date", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!first?.date) return NextResponse.json({ years: [] });

      const earliestYear = Number(String(first.date).slice(0, 4));
      const currentYear = new Date().getFullYear();
      const years: string[] = [];
      for (let y = currentYear; y >= earliestYear; y--) {
        const { count } = await admin
          .from("financial_transactions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .gte("date", `${y}-01-01`)
          .lte("date", `${y}-12-31`);
        if ((count ?? 0) > 0) years.push(String(y));
      }
      return NextResponse.json({ years });
    }

    if (!from || !to) {
      return NextResponse.json({ error: "from e to obrigatórios" }, { status: 400 });
    }

    // Todas as transações do período, paginando para não esbarrar no limite de linhas.
    const transactions: unknown[] = [];
    let start = 0;
    while (true) {
      const { data, error } = await admin
        .from("financial_transactions")
        .select("*")
        .eq("user_id", user.id)
        .gte("date", from)
        .lte("date", to)
        .order("date", { ascending: true })
        .order("created_at", { ascending: true })
        .range(start, start + CHUNK - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      transactions.push(...data);
      if (data.length < CHUNK) break;
      start += CHUNK;
    }

    return NextResponse.json({ transactions });
  } catch (error) {
    console.error("GET /api/financas/export error:", error);
    return NextResponse.json({ error: "Erro ao exportar", detail: String(error) }, { status: 500 });
  }
}
