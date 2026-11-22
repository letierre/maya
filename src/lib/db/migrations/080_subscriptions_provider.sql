-- Suporte a múltiplos provedores de checkout: Kiwify (Brasil) + Stripe
-- (internacional). A mesma tabela `subscriptions` guarda os dois; `provider`
-- marca de quem veio. `kiwify_subscription_id` correlaciona cancelamento/
-- renovação/recusa vindos do webhook da Kiwify.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'stripe';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS kiwify_subscription_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_kiwify_sub_id_idx
  ON subscriptions (kiwify_subscription_id)
  WHERE kiwify_subscription_id IS NOT NULL;
