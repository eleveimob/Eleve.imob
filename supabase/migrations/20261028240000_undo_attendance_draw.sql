-- Desfazer o sorteio da roleta do dia (só o gestor, com confirmação na tela).
-- A auditoria do sorteio desfeito não se perde: vai para attendance_draw_undo_log antes de liberar um novo
-- sorteio. Depois de desfeito, o sorteio automático das 09:30 não roda mais naquele dia, para o gestor decidir.

CREATE TABLE IF NOT EXISTS public.attendance_draw_undo_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES public.attendance_days(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  drawn_at timestamptz,
  performed_by uuid,
  algorithm text,
  eligible_count integer,
  eligible_fingerprint text,
  order_fingerprint text,
  undone_at timestamptz NOT NULL DEFAULT now(),
  undone_by uuid
);
CREATE INDEX IF NOT EXISTS attendance_draw_undo_log_day_idx ON public.attendance_draw_undo_log (attendance_date);

ALTER TABLE public.attendance_draw_undo_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_draw_undo_log FROM PUBLIC, anon;
GRANT SELECT ON public.attendance_draw_undo_log TO authenticated;
GRANT ALL ON public.attendance_draw_undo_log TO service_role;
DROP POLICY IF EXISTS eleve_undo_log_admin_read ON public.attendance_draw_undo_log;
CREATE POLICY eleve_undo_log_admin_read ON public.attendance_draw_undo_log FOR SELECT TO authenticated
  USING ((SELECT public.is_admin()));

CREATE OR REPLACE FUNCTION public.undo_attendance_draw()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  today date := public.attendance_local_date();
  target public.attendance_days%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode desfazer o sorteio da roleta.';
  END IF;

  SELECT * INTO target FROM public.attendance_days WHERE attendance_date = today FOR UPDATE;
  IF NOT FOUND OR (target.drawn_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.attendance_draw_audit WHERE day_id = target.id)) THEN
    RAISE EXCEPTION 'Não há sorteio de hoje para desfazer.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(target.id::text, 0));

  INSERT INTO public.attendance_draw_undo_log
    (day_id, attendance_date, drawn_at, performed_by, algorithm, eligible_count, eligible_fingerprint, order_fingerprint, undone_by)
  SELECT target.id, today, coalesce(a.drawn_at, target.drawn_at), a.performed_by, a.algorithm, a.eligible_count,
         a.eligible_fingerprint, a.order_fingerprint, (SELECT auth.uid())
  FROM (SELECT 1) one
  LEFT JOIN public.attendance_draw_audit a ON a.day_id = target.id;

  DELETE FROM public.attendance_draw_audit WHERE day_id = target.id;
  UPDATE public.attendance_entries SET draw_order = NULL, updated_at = clock_timestamp() WHERE day_id = target.id;
  UPDATE public.attendance_days SET drawn_at = NULL WHERE id = target.id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.undo_attendance_draw()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.undo_attendance_draw() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.undo_attendance_draw()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.undo_attendance_draw() TO authenticated, service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.auto_draw_attendance_if_due()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  today_sp date := public.attendance_local_date();
  now_sp time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  already_drawn boolean;
  checkin_ids uuid[];
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF now_sp < time '09:30:00' THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.attendance_days
    WHERE attendance_date = today_sp
      AND drawn_at IS NOT NULL
  ) INTO already_drawn;

  IF already_drawn THEN
    RETURN;
  END IF;

  -- O gestor desfez o sorteio de hoje: o próximo sorteio é decisão dele, não automático.
  IF EXISTS (SELECT 1 FROM public.attendance_draw_undo_log WHERE attendance_date = today_sp) THEN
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
$function$;
