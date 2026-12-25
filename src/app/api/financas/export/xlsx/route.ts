import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";
import { buildFinanceXlsx } from "@/lib/finance-xlsx";
import { monthInRange } from "@/lib/financas-budget";
import type { FinancialTransaction, FinancialBudget, FinancialRecurringBudget } from "@/types";
import type { CustomCat, UserCategory } from "@/lib/financas-categories";

const CHUNK = 1000;

// Exporta o ano em .xlsx no estilo da planilha do usuário:
// matriz categoria → subcategoria × 12 meses, com Planejado × Realizado lado a lado.
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const yearParam = req.nextUrl.searchParams.get("year");
  const year = Number(yearParam);
  if (!yearParam || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: "year inválido" }, { status: 400 });
  }

  const admin = getSupabaseAdmin();

  try {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const fromMonth = `${year}-01`;
    const toMonth = `${year}-12`;

    // Transações do ano (paginação para não esbarrar no limite de linhas).
    const transactions: FinancialTransaction[] = [];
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
      transactions.push(...(data as FinancialTransaction[]));
      if (data.length < CHUNK) break;
      start += CHUNK;
    }

    const [budgetsRes, recurringRes, catsRes, prefsRes] = await Promise.all([
      admin
        .from("financial_budgets")
        .select("*")
        .eq("user_id", user.id)
        .gte("month", fromMonth)
        .lte("month", toMonth),
      admin.from("recurring_budgets").select("*").eq("user_id", user.id),
      admin.from("user_categories").select("*").eq("user_id", user.id),
      admin.from("user_preferences").select("context").eq("user_id", user.id).maybeSingle(),
    ]);

    const explicit = (budgetsRes.data ?? []) as FinancialBudget[];
    const templates = (recurringRes.data ?? []) as FinancialRecurringBudget[];
    const userCategories = (catsRes.data ?? []) as UserCategory[];
    const ctx = (prefsRes.data?.context ?? {}) as Record<string, unknown>;

    const lang =
      ctx.language === "es" ? "es" : ctx.language === "en" ? "en" : "pt";
    const customCat = (ctx.custom_fin_cat as CustomCat | null) ?? null;

    // Materializa os orçamentos recorrentes nos 12 meses do ano
    // (explícito vence sobre o template no mesmo mês/categoria/subcategoria).
    const planned: FinancialBudget[] = explicit.map((b) => ({ ...b }));
    const explicitKeys = new Map<string, Set<string>>();
    for (const b of explicit) {
      const key = `${b.category}::${b.subcategory ?? ""}`;
      const set = explicitKeys.get(b.month) ?? new Set<string>();
      set.add(key);
      explicitKeys.set(b.month, set);
    }
    for (let m = 1; m <= 12; m++) {
      const month = `${year}-${String(m).padStart(2, "0")}`;
      for (const tpl of templates) {
        if (!monthInRange(tpl.start_month, month, tpl.end_month)) continue;
        const key = `${tpl.category}::${tpl.subcategory}`;
        if (explicitKeys.get(month)?.has(key)) continue;
        planned.push({
          id: `rec_${tpl.id}`,
          user_id: user.id,
          category: tpl.category,
          subcategory: tpl.subcategory || null,
          monthly_limit: tpl.monthly_limit,
          month,
          created_at: tpl.created_at,
        });
      }
    }

    if (transactions.length === 0 && planned.length === 0) {
      return NextResponse.json({ error: "sem_dados" }, { status: 404 });
    }

    const buffer = await buildFinanceXlsx({
      year,
      transactions,
      budgets: planned,
      userCategories,
      customCat,
      lang,
    });

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="financas-${year}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/financas/export/xlsx error:", error);
    return NextResponse.json({ error: "Erro ao exportar", detail: String(error) }, { status: 500 });
  }
}
