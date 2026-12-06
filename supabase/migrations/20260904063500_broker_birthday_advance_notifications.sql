-- ELEVE: lembretes de aniversário com até 3 dias de antecedência.
-- Exclusivo para a conta principal do gestor.

CREATE OR REPLACE FUNCTION public.manager_broker_birthdays_upcoming(
  _days_ahead integer DEFAULT 3
)
RETURNS TABLE (
  broker_id uuid,
  broker_name text,
  photo_url text,
  birth_date date,
  next_birthday date,
  days_until integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente Arthur Barcellos pode consultar lembretes de aniversário da equipe.';
  END IF;

  IF _days_ahead IS NULL OR _days_ahead < 1 OR _days_ahead > 31 THEN
    RAISE EXCEPTION 'O período de antecedência deve estar entre 1 e 31 dias.';
  END IF;

  RETURN QUERY
  WITH upcoming_dates AS (
    SELECT
      today_sp + offset_days AS target_date,
      offset_days AS days_until
    FROM generate_series(1, _days_ahead) AS offset_days
  )
  SELECT
    b.id AS broker_id,
    b.name AS broker_name,
    b.photo_url,
    d.birth_date,
    u.target_date AS next_birthday,
    u.days_until::integer
  FROM public.broker_private_details d
  JOIN public.brokers b
    ON b.id = d.broker_id
  JOIN upcoming_dates u
    ON extract(month from d.birth_date) = extract(month from u.target_date)
   AND extract(day from d.birth_date) = extract(day from u.target_date)
  WHERE b.active = true
    AND d.birth_date IS NOT NULL
  ORDER BY u.target_date, b.name;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.manager_broker_birthdays_upcoming(integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.manager_broker_birthdays_upcoming(integer)
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.manager_broker_birthdays_upcoming(integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.manager_broker_birthdays_upcoming(integer)
TO authenticated, service_role'; END IF; END $g$;

SELECT 'LEMBRETES DE ANIVERSARIO COM 3 DIAS DE ANTECEDENCIA INSTALADOS COM SUCESSO' AS resultado;
