-- Fecha a escalada de privilégio (Flaw 9): qualquer usuário autenticado podia se
-- promover a admin via PostgREST (anon/authenticated) porque user_roles não tinha
-- Row Level Security e a anon key é pública.
--
-- A checagem canônica de admin (requireAdmin em src/app/api/admin/route.ts) lê esta
-- tabela via service role, que IGNORA RLS — por isso habilitar RLS SEM policies não
-- quebra nada e bloqueia anon/authenticated por completo.
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;

-- Sem policies: apenas o service role lê/escreve. anon/authenticated não enxergam
-- nem alteram nada (RLS nega por padrão). A promoção de admins continua sendo feita
-- manualmente no SQL Editor (ou via rotas admin, que usam service role).
