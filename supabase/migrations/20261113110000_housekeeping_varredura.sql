-- Varredura 2026-11-E: correções de manutenção achadas na auditoria. Idempotente e não destrutiva para dados do usuário.
-- 1) cron.job_run_details crescia sem limpeza (31 mil linhas em 19 dias, 24 MB): mantém 7 dias.
-- 2) roleta-tablet assina tabela fora da publicação do Realtime (attendance_checkin_snapshot): nunca recebia o evento.
-- 3) user_presence_sessions (sessões de aba do registro de uso): só serve para limitar o tempo por batimento; o agregado diário fica. Mantém 120 dias.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'limpa-historico-do-cron';
    PERFORM cron.schedule('limpa-historico-do-cron', '30 7 * * *', $job$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$job$);
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'limpa-sessoes-de-presenca';
    PERFORM cron.schedule('limpa-sessoes-de-presenca', '40 7 * * *', $job$DELETE FROM public.user_presence_sessions WHERE last_seen_at < now() - interval '120 days'$job$);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'attendance_checkin_snapshot' AND c.relkind = 'r')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'attendance_checkin_snapshot') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_checkin_snapshot;
  END IF;
END $$;
