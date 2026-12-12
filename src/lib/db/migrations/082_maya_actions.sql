-- 082: ação sugerida da Maya ("Jarvis") — uma ação ativa por usuário com seguimento.
--
-- A Maya propõe UMA ação por vez e faz seguimento dela (não ação nova a cada abertura).
-- A conclusão é detectada pelos dados do app (âncora verificável), nunca perguntando
-- "você fez?". Estados: proposed → done | missed | declined | expired.
--
-- Service-role only (sem policy), como 056/057/058. O índice único parcial garante no
-- banco o invariante "no máximo UMA ação proposed por usuário".

create table if not exists maya_actions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  action_text    text not null,               -- o que foi proposto ("caminhada leve de 20 min")
  anchor_kind    text not null,               -- enum fechado p/ detecção: exercise|breathing|sleep|checkin|goal|plan
  rationale      text,                        -- por que propôs (para follow-up sem contradição)
  status         text not null default 'proposed',  -- proposed|done|missed|declined|expired
  proposed_date  text,                        -- YYYY-MM-DD local de quando foi proposto
  target_date    text,                        -- YYYY-MM-DD local para quando valia
  followup_count int not null default 0,
  completed_at   timestamptz,
  completed_via  text,                        -- qual âncora detectou 'done'
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists maya_actions_user_status_idx on maya_actions (user_id, status);
create index if not exists maya_actions_created_idx on maya_actions (created_at desc);

-- invariante: no máximo UMA ação 'proposed' por usuário
create unique index if not exists maya_actions_one_active_idx on maya_actions (user_id) where status = 'proposed';

alter table maya_actions enable row level security;
