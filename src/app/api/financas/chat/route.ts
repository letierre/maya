import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { hasActiveSubscription, subscriptionRequired } from "@/lib/subscription-guard";
import { NextResponse } from "next/server";
import { buildFinanceContext, buildFinanceSystemPrompt } from "@/lib/finance-assistant";
import { callLLM } from "@/lib/llm";

/** Primeiro dia do mês, N meses atrás (hora local), no formato YYYY-MM-DD. */
function monthsAgoYMD(n: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  }

  if (!(await hasActiveSubscription(user.id))) return subscriptionRequired();

  try {
    const body = await request.json();
    const messages = body.messages as { role: string; content: string }[];

    if (!messages || messages.length === 0) {
      return NextResponse.json({ error: "messages obrigatorio" }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // Janela de 12 meses: do 1º dia do mês (11 meses atrás) até hoje.
    const start = monthsAgoYMD(11);

    const [{ data: txs }, { data: budgets }, { data: userCategories }, { data: prefs }] =
      await Promise.all([
        admin
          .from("financial_transactions")
          .select("date, type, category, subcategory, description, amount")
          .eq("user_id", user.id)
          .gte("date", start),
        admin
          .from("financial_budgets")
          .select("month, category, subcategory, amount")
          .eq("user_id", user.id)
          .gte("month", start.slice(0, 7)),
        admin
          .from("user_categories")
          .select("*")
          .eq("user_id", user.id),
        admin
          .from("user_preferences")
          .select("context")
          .eq("user_id", user.id)
          .single(),
      ]);

    // Saldo anterior à janela (para o saldo acumulado ficar correto).
    const { data: prior } = await admin
      .from("financial_transactions")
      .select("type, amount")
      .eq("user_id", user.id)
      .lt("date", start);

    const saldoAnterior = (prior || []).reduce((acc, tx) => {
      const amount = Number(tx.amount) || 0;
      return acc + (tx.type === "receita" ? amount : -amount);
    }, 0);

    const ctxObj = (prefs?.context as Record<string, unknown>) || {};
    const ctx = buildFinanceContext(txs || [], budgets || [], userCategories || [], {
      language: (ctxObj.language as string) || undefined,
      currency: (ctxObj.currency as string) || undefined,
      saldoAnterior,
    });

    const systemPrompt = buildFinanceSystemPrompt(ctx);

    const userMessage = messages.map((m) => `${m.role}: ${m.content}`).join("\n\n");

    const reply = await callLLM(systemPrompt, userMessage, {
      maxTokens: 500,
      temperature: 0.5,
      feature: "finance_chat",
      userId: user.id,
    });

    return NextResponse.json({ reply });
  } catch (error) {
    console.error("POST /api/financas/chat error:", error);
    return NextResponse.json(
      { error: "Erro ao processar chat de financas", detail: String(error) },
      { status: 500 },
    );
  }
}
