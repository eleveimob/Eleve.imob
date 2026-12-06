-- Lembrete de plantão sem lançamento: lista os plantões de um dia que já passou e não têm relatório de atendimento.
-- Só o serviço (função de notificações agendadas) executa; nenhum usuário chama isto direto. Aditivo e idempotente.

CREATE OR REPLACE FUNCTION public.duty_unreported_for_day(_day date)
RETURNS TABLE (broker_id uuid, user_id uuid, broker_name text, duty_date date, location_id text, location_name text, shift text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH raw AS (
    SELECT s.updated_at, s.locations, a.key,
           public.safe_uuid(a.value #>> '{}') AS broker_id,
           public.safe_date(split_part(a.key, '|', 2)) AS duty_date
    FROM public.duty_schedules s
    CROSS JOIN LATERAL jsonb_each(s.assignments) a
    WHERE s.start_date <= _day AND s.start_date + s.days - 1 >= _day
      AND jsonb_typeof(a.value) = 'string'
      AND a.key ~ '^[^|]+[|][0-9]{4}-[0-9]{2}-[0-9]{2}[|](morning|afternoon)$'
  ),
  parsed AS (
    SELECT DISTINCT ON (split_part(key, '|', 1), duty_date, split_part(key, '|', 3))
      split_part(key, '|', 1) AS location_id,
      duty_date,
      split_part(key, '|', 3) AS shift,
      raw.broker_id,
      (SELECT l ->> 'name' FROM jsonb_array_elements(locations) l WHERE l ->> 'id' = split_part(key, '|', 1) LIMIT 1) AS location_name
    FROM raw
    WHERE raw.broker_id IS NOT NULL AND duty_date = _day
    ORDER BY split_part(key, '|', 1), duty_date, split_part(key, '|', 3), updated_at DESC
  )
  SELECT p.broker_id, pr.id, b.name, p.duty_date, p.location_id, COALESCE(p.location_name, p.location_id), p.shift
  FROM parsed p
  JOIN public.brokers b ON b.id = p.broker_id
  JOIN public.profiles pr ON pr.broker_id = p.broker_id AND pr.approved
  WHERE _day < (now() AT TIME ZONE 'America/Sao_Paulo')::date
    AND NOT EXISTS (
      SELECT 1 FROM public.duty_attendance_reports r
      WHERE r.broker_id = p.broker_id AND r.duty_date = p.duty_date AND r.location_id = p.location_id AND r.shift = p.shift
    );
$function$;

DO $g$ BEGIN IF to_regprocedure('public.duty_unreported_for_day(date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.duty_unreported_for_day(date) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.duty_unreported_for_day(date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.duty_unreported_for_day(date) TO service_role'; END IF; END $g$;
