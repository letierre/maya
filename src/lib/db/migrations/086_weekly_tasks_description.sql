-- Adiciona descrição opcional às tarefas do planejamento semanal
-- (paridade com a agenda, que já tem descrição nos itens)
ALTER TABLE weekly_tasks ADD COLUMN IF NOT EXISTS description TEXT;
