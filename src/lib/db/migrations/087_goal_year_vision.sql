-- Metas: hierarquia do ciclo — ano na meta anual + vínculo com a visão de 5 anos.
-- A meta anual passa a ter um `year` (a qual ano pertence) e `linked_vision_id`
-- (a visão da qual ela faz parte). O vínculo é obrigatório na criação de metas
-- novas, mas fica nullable aqui para as metas antigas serem conectadas depois.

ALTER TABLE goals ADD COLUMN IF NOT EXISTS year INTEGER;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS linked_vision_id UUID REFERENCES area_visions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_goals_user_year ON goals(user_id, year);
CREATE INDEX IF NOT EXISTS idx_goals_linked_vision ON goals(linked_vision_id);

-- Backfill do ano para metas existentes: ano do prazo, senão ano de criação,
-- senão o ano atual.
UPDATE goals
SET year = COALESCE(
  EXTRACT(YEAR FROM target_date)::int,
  EXTRACT(YEAR FROM created_at)::int,
  EXTRACT(YEAR FROM now())::int
)
WHERE year IS NULL;
