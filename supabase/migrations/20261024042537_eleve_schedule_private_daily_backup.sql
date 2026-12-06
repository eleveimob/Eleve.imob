DO $cron$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='eleve-daily-backup-18h') THEN
  PERFORM cron.schedule(
    'eleve-daily-backup-18h',
    '0 21 * * *',  -- 21 UTC = 18:00 America/Sao_Paulo
    $cmd$SELECT net.http_post(
       url:='https://mtgpavscqncsyhraoiaa.supabase.co/functions/v1/daily-backup',
       headers:=jsonb_build_object(
         'Content-Type','application/json',
         'x-web-push-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='eleve_backup_cron_secret')
       ),
       body:='{}'::jsonb,
       timeout_milliseconds:=120000
    )$cmd$
  );
 END IF;
END $cron$;
