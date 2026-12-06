-- ELEVE - WEB PUSH PERSISTENTE
-- Execute no SQL Editor do Lovable Cloud / Supabase quando a migration automática não for aplicada.
-- Depois, configure as chaves VAPID nas Edge Functions.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON public.push_subscriptions(user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
REVOKE ALL ON public.push_subscriptions FROM anon;
DROP POLICY IF EXISTS "push subscriptions own read" ON public.push_subscriptions;
CREATE POLICY "push subscriptions own read" ON public.push_subscriptions FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "push subscriptions own insert" ON public.push_subscriptions;
CREATE POLICY "push subscriptions own insert" ON public.push_subscriptions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "push subscriptions own update" ON public.push_subscriptions;
CREATE POLICY "push subscriptions own update" ON public.push_subscriptions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "push subscriptions own delete" ON public.push_subscriptions;
CREATE POLICY "push subscriptions own delete" ON public.push_subscriptions FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, event_key)
);
CREATE INDEX IF NOT EXISTS push_deliveries_user_id_idx ON public.push_deliveries(user_id, sent_at DESC);
ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.push_deliveries TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.push_deliveries FROM authenticated, anon;
DROP POLICY IF EXISTS "push deliveries own read" ON public.push_deliveries;
CREATE POLICY "push deliveries own read" ON public.push_deliveries FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.set_push_subscription_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER push_subscriptions_updated_at BEFORE UPDATE ON public.push_subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_push_subscription_updated_at();

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Crie no Vault: eleve_project_url, eleve_publishable_key e eleve_web_push_cron_secret.
-- O mesmo valor de eleve_web_push_cron_secret deve existir como WEB_PUSH_CRON_SECRET na Edge Function.

SELECT cron.unschedule('eleve-web-push-reminders')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'eleve-web-push-reminders');

-- A cada 5 minutos: precisão suficiente para o alerta de 30 minutos e baixa latência para novas vendas/oportunidades.
SELECT cron.schedule(
  'eleve-web-push-reminders',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_project_url') || '/functions/v1/process-scheduled-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_publishable_key'),
      'x-web-push-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_web_push_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  );
  $$
);
