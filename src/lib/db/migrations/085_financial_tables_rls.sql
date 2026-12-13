-- Fecha o RLS residual (Flaw 14) nas tabelas financeiras, cujo DDL está fora deste
-- repositório. financial_transactions e financial_budgets têm coluna user_id
-- (confirmado pelo uso no código: todas as rotas de /api/financas filtram por user_id,
-- ex. transactions/route.ts e budgets/route.ts).
--
-- São lidas/escritas tanto pelo client do usuário (supabase.from(...).eq("user_id", ...))
-- quanto pelo service role. A policy "auth.uid() = user_id" casa com o filtro que as
-- rotas já aplicam, então nada quebra — e bloqueia o acesso direto via PostgREST.
ALTER TABLE financial_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "financial_transactions_own" ON financial_transactions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE financial_budgets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "financial_budgets_own" ON financial_budgets
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- financial_categories não é referenciada em lugar nenhum do código (possível tabela
-- legada). Se existir no banco, confira a coluna de dono e habilite RLS manualmente.
