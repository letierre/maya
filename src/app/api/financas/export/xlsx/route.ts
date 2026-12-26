import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";
import { buildFinanceXlsx, yearMonthSpecs } from "@/lib/finance-xlsx";
import { monthInRange } from "@/lib/financas-budget";
import type { FinancialTransaction, FinancialBudget, FinancialRecurringBudget } from "@/types";
import type { CustomCat, UserCategory } from "@/lib/financas-categories";
import type { Lang } from "@/lib/i18n";

const CHUNK = 1000;

// Exporta em .xlsx no estilo da planilha do usuário.
// - ?year=YYYY  → matriz categoria → subcategoria × 12 meses (Planejado × Realizado)
// - ?month=YYYY-MM → mesma matriz, mas com uma única coluna Planejado × Realizado
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const yearParam = req.nextUrl.searchParams.get("year");
  const monthParam = req.nextUrl.searchParams.get("month");

  let from: string;
  let to: string;
  let fromMonth: string;
  let toMonth: string;
  let year: number | null = null;
  let month: string | null = null;

  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [my, mm] = monthParam.split("-").map(Number);
    if (mm < 1 || mm > 12) return NextResponse.json({ error: "month inválido" }, { status: 400 });
    const lastDay = new Date(my, mm, 0).getDate();
    from = `${monthParam}-01`;
    to = `${monthParam}-${String(lastDay).padStart(2, "0")}`;
    fromMonth = monthParam;
    toMonth = monthParam;
    month = monthParam;
  } else if (yearParam && Number.isInteger(Number(yearParam))) {
    year = Number(yearParam);
    if (year < 2000 || year > 2100) return NextResponse.json({ error: "year inválido" }, { status: 400 });
    from = `${year}-01-01`;
    to = `${year}-12-31`;
    fromMonth = `${year}-01`;
    toMonth = `${year}-12`;
  } else {
    return NextResponse.json({ error: "year ou month obrigatório" }, { status: 400 });
  }

  const admin = getSupabaseAdmin();

  try {
    // Transações do período (paginação para não esbarrar no limite de linhas).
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

    const lang: Lang = ctx.language === "es" ? "es" : ctx.language === "en" ? "en" : "pt";
    const customCat = (ctx.custom_fin_cat as CustomCat | null) ?? null;

    // Materializa os orçamentos recorrentes nos meses do período
    // (explícito vence sobre o template no mesmo mês/categoria/subcategoria).
    const planned: FinancialBudget[] = explicit.map((b) => ({ ...b }));
    const explicitKeys = new Map<string, Set<string>>();
    for (const b of explicit) {
      const key = `${b.category}::${b.subcategory ?? ""}`;
      const set = explicitKeys.get(b.month) ?? new Set<string>();
      set.add(key);
      explicitKeys.set(b.month, set);
    }

    const monthsToFill = month
      ? [month]
      : Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, "0")}`);

    for (const ym of monthsToFill) {
      for (const tpl of templates) {
        if (!monthInRange(tpl.start_month, ym, tpl.end_month)) continue;
        const key = `${tpl.category}::${tpl.subcategory}`;
        if (explicitKeys.get(ym)?.has(key)) continue;
        planned.push({
          id: `rec_${tpl.id}`,
          user_id: user.id,
          category: tpl.category,
          subcategory: tpl.subcategory || null,
          monthly_limit: tpl.monthly_limit,
          month: ym,
          created_at: tpl.created_at,
        });
      }
    }

    if (transactions.length === 0 && planned.length === 0) {
      return NextResponse.json({ error: "sem_dados" }, { status: 404 });
    }

    const base = { transactions, budgets: planned, userCategories, customCat, lang };

    if (month) {
      const [my, mm] = month.split("-").map(Number);
      const loc = lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR";
      const monthLabel = new Date(my, mm - 1, 1).toLocaleDateString(loc, { month: "long", year: "numeric" });
      const buffer = await buildFinanceXlsx({ ...base, sheetName: monthLabel, months: [{ index: mm - 1, label: monthLabel }] });
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="financas-${month}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const buffer = await buildFinanceXlsx({ ...base, sheetName: String(year as number), months: yearMonthSpecs(lang) });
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
