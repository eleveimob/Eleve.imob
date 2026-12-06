-- Backup diário passa das 18h para as 22h (horário de Brasília) = 01:00 UTC. O nome do job é mantido.
DO $cron$
BEGIN
  PERFORM cron.alter_job(jobid, schedule := '0 1 * * *') FROM cron.job WHERE jobname = 'eleve-daily-backup-18h';
END $cron$;
