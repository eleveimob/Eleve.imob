CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE OR REPLACE FUNCTION public._draw_attendance_order_core(
  _day_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  active_count integer := 0;
  ordered_count integer := 0;
  previous_signature text;
  new_signature text;
  attempt integer := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.attendance_days
    WHERE id = _day_id
  ) THEN
    RAISE EXCEPTION 'Dia de atendimento nao encontrado.';
  END IF;

  SELECT
    count(*)::integer,
    count(draw_order)::integer,
    string_agg(
      id::text,
      ','
      ORDER BY draw_order NULLS LAST, id
    )
  INTO
    active_count,
    ordered_count,
    previous_signature
  FROM public.attendance_entries
  WHERE day_id = _day_id
    AND status <> 'absent';

  IF active_count = 0 THEN
    RAISE EXCEPTION 'Selecione pelo menos um corretor para a roleta.';
  END IF;

  IF ordered_count <> active_count THEN
    previous_signature := NULL;
  END IF;

  LOOP
    attempt := attempt + 1;

    WITH randomized AS (
      SELECT
        id,
        row_number() OVER (
          ORDER BY gen_random_uuid()
        )::integer AS pos
      FROM public.attendance_entries
      WHERE day_id = _day_id
        AND status <> 'absent'
    )
    UPDATE public.attendance_entries e
    SET draw_order = r.pos
    FROM randomized r
    WHERE e.id = r.id;

    SELECT string_agg(
      id::text,
      ','
      ORDER BY draw_order, id
    )
    INTO new_signature
    FROM public.attendance_entries
    WHERE day_id = _day_id
      AND status <> 'absent';

    EXIT WHEN active_count <= 1;
    EXIT WHEN previous_signature IS NULL;
    EXIT WHEN new_signature IS DISTINCT FROM previous_signature;
    EXIT WHEN attempt >= 25;
  END LOOP;

  UPDATE public.attendance_entries
  SET draw_order = NULL
  WHERE day_id = _day_id
    AND status = 'absent'
    AND draw_order IS NOT NULL;

  UPDATE public.attendance_days
  SET drawn_at = clock_timestamp()
  WHERE id = _day_id;
END;
$$;
CREATE OR REPLACE FUNCTION public._generate_attendance_order_core(
  _broker_ids uuid[],
  _created_by uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  clean_ids uuid[];
BEGIN
  SELECT coalesce(
    array_agg(b.id ORDER BY b.id),
    ARRAY[]::uuid[]
  )
  INTO clean_ids
  FROM public.brokers b
  WHERE b.active = true
    AND b.id = ANY(coalesce(_broker_ids, ARRAY[]::uuid[]));

  IF cardinality(clean_ids) = 0 THEN
    RAISE EXCEPTION 'Selecione pelo menos um corretor ativo.';
  END IF;

  INSERT INTO public.attendance_days(
    attendance_date,
    created_by
  )
  VALUES (
    public.attendance_local_date(),
    _created_by
  )
  ON CONFLICT (attendance_date)
  DO UPDATE SET
    created_by = coalesce(
      public.attendance_days.created_by,
      EXCLUDED.created_by
    )
  RETURNING id
  INTO resolved_day_id;

  INSERT INTO public.attendance_entries(
    day_id,
    broker_id,
    status,
    updated_at
  )
  SELECT
    resolved_day_id,
    broker_id,
    'present'::public.attendance_status,
    clock_timestamp()
  FROM unnest(clean_ids) AS broker_id
  ON CONFLICT (day_id, broker_id)
  DO NOTHING;

  UPDATE public.attendance_entries
  SET
    status = 'present',
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND broker_id = ANY(clean_ids)
    AND status = 'absent';

  UPDATE public.attendance_entries
  SET
    status = 'absent',
    draw_order = NULL,
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND NOT (broker_id = ANY(clean_ids))
    AND status <> 'absent';

  PERFORM public._draw_attendance_order_core(resolved_day_id);

  RETURN resolved_day_id;
END;
$$;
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

DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public._draw_attendance_order_core(uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public._generate_attendance_order_core(uuid[],uuid)') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public._generate_attendance_order_core(uuid[],uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.auto_draw_attendance_if_due() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
-- Executável apenas pelo agendador (postgres); nenhuma RPC pública ou de corretor.
DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.auto_draw_attendance_if_due() TO postgres'; END IF; END $g$;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='eleve-auto-draw-attendance') THEN
    PERFORM cron.schedule('eleve-auto-draw-attendance','*/5 * * * *',
      'SELECT public.auto_draw_attendance_if_due();');
  END IF;
END $$;
