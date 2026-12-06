-- RESILIÊNCIA DAS AUTOMAÇÕES ELEVE
-- Impede sorteios concorrentes e substitui o agendamento legado por um nome neutro da marca.

CREATE OR REPLACE FUNCTION public.auto_draw_attendance_if_due()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
  now_sp time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  already_drawn boolean;
  checkin_ids uuid[];
BEGIN
  -- Evita duas execuções concorrentes do pg_cron alterarem a mesma roleta.
  IF NOT pg_try_advisory_xact_lock(hashtext('eleve-auto-draw-attendance')) THEN
    RETURN;
  END IF;

  PERFORM public.close_expired_attendance_days();

  IF now_sp < time '09:30:00' THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.attendance_days
    WHERE attendance_date = today_sp
      AND drawn_at IS NOT NULL
  ) INTO already_drawn;

  IF already_drawn THEN
    RETURN;
  END IF;

  SELECT coalesce(array_agg(DISTINCT c.broker_id), ARRAY[]::uuid[])
  INTO checkin_ids
  FROM public.attendance_checkins c
  JOIN public.brokers b ON b.id = c.broker_id AND b.active
  WHERE c.checkin_date = today_sp;

  IF cardinality(checkin_ids) = 0 THEN
    RETURN;
  END IF;

  PERFORM public._generate_attendance_order_core(checkin_ids, NULL);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.auto_draw_attendance_if_due() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.auto_draw_attendance_if_due() TO service_role'; END IF; END $g$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname IN ('eleve-auto-draw-attendance', 'eleve-auto-draw-attendance');

    PERFORM cron.schedule(
      'eleve-auto-draw-attendance',
      '*/5 * * * *',
      $cron$SELECT public.auto_draw_attendance_if_due();$cron$
    );
  END IF;
END;
$$;