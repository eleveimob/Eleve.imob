-- Datas "de hoje" no horário de Brasília.
-- current_date no banco é UTC: a partir das 21h (Brasília) já é o dia seguinte. A roleta gerada à noite
-- caía no dia seguinte enquanto a tela consultava o dia de hoje (attendance_local_date()).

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

DO $g$ BEGIN IF to_regprocedure('public._generate_attendance_order_core(uuid[], uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public._generate_attendance_order_core(uuid[], uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public._generate_attendance_order_core(uuid[], uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public._generate_attendance_order_core(uuid[], uuid) TO service_role'; END IF; END $g$;

-- Padrões de data das tabelas também em Brasília.
ALTER TABLE public.attendance_days ALTER COLUMN attendance_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.property_captures ALTER COLUMN captured_at SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.financial_expenses ALTER COLUMN expense_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.personal_expenses ALTER COLUMN expense_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.personal_incomes ALTER COLUMN income_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
