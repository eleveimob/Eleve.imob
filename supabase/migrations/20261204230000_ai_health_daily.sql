-- Teste diário das IAs (8h de Brasília): a Edge Function avisa o Gestor quando um serviço de IA não responde.
select cron.unschedule(jobid) from cron.job where jobname = 'eleve-ai-health-daily';
select cron.schedule('eleve-ai-health-daily', '0 11 * * *', $cron$
  select net.http_post(
    url := 'https://xomwypeogtrwghbcgnbf.supabase.co/functions/v1/whatsapp-bot',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-whatsapp-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'eleve_whatsapp_cron_secret')
    ),
    body := '{"action":"ai_health_daily"}'::jsonb,
    timeout_milliseconds := 140000
  )
$cron$);
