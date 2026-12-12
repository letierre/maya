-- Fecha o "banco aberto" (Flaw 14): a maioria das tabelas foi criada sem Row Level
-- Security, então ficava inteiramente acessível via PostgREST (anon/authenticated).
--
-- Todo o acesso a dados do app passa por service role (getSupabaseAdmin), que IGNORA
-- RLS — por isso habilitar RLS não quebra nenhuma rota existente. O objetivo aqui é
-- remover o acesso direto de anon/authenticated, mantendo policies por usuário para
-- qualquer acesso direto futuro.
--
-- Convenção:
--   * Tabelas com coluna de dono (user_id / reported_by) → policy "for all" escopada ao dono.
--   * community_posts/comments → leitura para qualquer membro logado (conteúdo é público na comunidade).
--   * Tabelas sem coluna de dono (dono indireto via FK) → RLS ligado SEM policy (só service role).

-- ── Dono direto: user_id ──────────────────────────────────────────────────────
alter table meals enable row level security;
create policy "meals_own" on meals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table sleep_logs enable row level security;
create policy "sleep_logs_own" on sleep_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table push_subscriptions enable row level security;
create policy "push_subscriptions_own" on push_subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table weekly_tasks enable row level security;
create policy "weekly_tasks_own" on weekly_tasks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table goals enable row level security;
create policy "goals_own" on goals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table weekly_plans enable row level security;
create policy "weekly_plans_own" on weekly_plans for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table goal_ai_events enable row level security;
create policy "goal_ai_events_own" on goal_ai_events for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table chat_messages enable row level security;
create policy "chat_messages_own" on chat_messages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table agenda_items enable row level security;
create policy "agenda_items_own" on agenda_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table community_likes enable row level security;
create policy "community_likes_own" on community_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table community_post_helpful enable row level security;
create policy "community_post_helpful_own" on community_post_helpful for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table running_sessions enable row level security;
create policy "running_sessions_own" on running_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table mapbox_usage enable row level security;
create policy "mapbox_usage_own" on mapbox_usage for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table user_categories enable row level security;
create policy "user_categories_own" on user_categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table shopping_items enable row level security;
create policy "shopping_items_own" on shopping_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table quarterly_cycles enable row level security;
create policy "quarterly_cycles_own" on quarterly_cycles for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table key_results enable row level security;
create policy "key_results_own" on key_results for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table area_visions enable row level security;
create policy "area_visions_own" on area_visions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table user_books enable row level security;
create policy "user_books_own" on user_books for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table reading_books enable row level security;
create policy "reading_books_own" on reading_books for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table reading_sessions enable row level security;
create policy "reading_sessions_own" on reading_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table reading_settings enable row level security;
create policy "reading_settings_own" on reading_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table onboarding_responses enable row level security;
create policy "onboarding_responses_own" on onboarding_responses for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table shopping_lists enable row level security;
create policy "shopping_lists_own" on shopping_lists for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table goal_daily_status enable row level security;
create policy "goal_daily_status_own" on goal_daily_status for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table practice_sessions enable row level security;
create policy "practice_sessions_own" on practice_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table check_ins enable row level security;
create policy "check_ins_own" on check_ins for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table user_preferences enable row level security;
create policy "user_preferences_own" on user_preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table user_achievements enable row level security;
create policy "user_achievements_own" on user_achievements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table diary_entries enable row level security;
create policy "diary_entries_own" on diary_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── Dono direto: reported_by (exceção de nome) ───────────────────────────────
alter table community_reports enable row level security;
create policy "community_reports_own" on community_reports for all using (auth.uid() = reported_by) with check (auth.uid() = reported_by);

-- ── Comunidade: conteúdo público para membros logados, escrita só do dono ────
alter table community_posts enable row level security;
create policy "community_posts_read_members" on community_posts for select using (auth.role() = 'authenticated');
create policy "community_posts_own" on community_posts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table community_comments enable row level security;
create policy "community_comments_read_members" on community_comments for select using (auth.role() = 'authenticated');
create policy "community_comments_own" on community_comments for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── Dono indireto via FK (sem user_id): RLS ligado SEM policy → só service role.
--     goal_stages/actions → goals; weekly_focus_goals/reviews → weekly_plans;
--     quarterly_reviews → quarterly_cycles.
alter table goal_stages enable row level security;
alter table goal_actions enable row level security;
alter table weekly_focus_goals enable row level security;
alter table weekly_reviews enable row level security;
alter table quarterly_reviews enable row level security;

-- ── Observação ────────────────────────────────────────────────────────────────
-- financial_transactions / financial_budgets / financial_categories não estão neste
-- repositório (DDL externa). Conferir RLS nelas manualmente no Supabase:
--   select tablename from pg_tables where schemaname = 'public' and rowsecurity = false;
