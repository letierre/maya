-- ── Alinha "mostrar no resumo da semana" (show_in_hub) à regra nova ─────────
-- Regra: tarefas aparecem por padrão no hub Lista; compromissos (muitas vezes
-- recorrentes/cotidianos) ficam fora por padrão. O usuário ainda pode mudar
-- caso a caso pelo toggle "Mostrar no resumo da semana".
--
-- Esse UPDATE é um acerto de dados (não de schema): durante o período em que o
-- padrão do front vinha desmarcado, itens novos foram gravados com
-- show_in_hub = false para os DOIS tipos. Aqui restauramos o padrão correto.
UPDATE agenda_items SET show_in_hub = TRUE  WHERE item_type = 'tarefa';
UPDATE agenda_items SET show_in_hub = FALSE WHERE item_type = 'compromisso';
