-- Escalas inteligentes: quem está fazendo menos plantões nas escalas salvas dos últimos 60 dias (e as já montadas à frente).
-- Participam da comparação os corretores ativos incluídos em alguma dessas escalas. Se o mesmo plantão (local, dia, turno)
-- aparece em mais de uma escala salva, vale a mais recente. Entra na lista quem tem até 75% da média.
CREATE OR REPLACE FUNCTION public.duty_low_participation()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  since date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - 60;
  result jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT public.can_edit_duty_schedules() THEN
    RETURN jsonb_build_object('notify', false, 'average', 0, 'brokers', '[]'::jsonb);
  END IF;
  WITH s AS (
    SELECT d.* FROM public.duty_schedules d WHERE d.start_date + (d.days - 1) >= since
  ), slots AS (
    SELECT DISTINCT ON (a.key) a.key, a.value AS broker_id
      FROM s CROSS JOIN LATERAL jsonb_each_text(s.assignments) a
     WHERE split_part(a.key, '|', 2) >= since::text
     ORDER BY a.key, s.updated_at DESC
  ), people AS (
    SELECT DISTINCT b.id, b.name::text AS name
      FROM s CROSS JOIN LATERAL unnest(s.broker_ids) p(broker_id)
      JOIN public.brokers b ON b.id::text = p.broker_id::text AND b.active IS TRUE AND b.archived_at IS NULL
  ), counts AS (
    SELECT p.id, p.name, count(x.key)::int AS shifts
      FROM people p LEFT JOIN slots x ON x.broker_id = p.id::text
     GROUP BY p.id, p.name
  ), avg_count AS (
    SELECT coalesce(avg(shifts), 0)::numeric AS value FROM counts
  )
  SELECT jsonb_build_object(
    'notify', EXISTS (SELECT 1 FROM public.duty_schedule_editors e WHERE e.user_id = auth.uid()),
    'average', round((SELECT value FROM avg_count), 1),
    'brokers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'shifts', c.shifts) ORDER BY c.shifts, c.name)
        FROM counts c, avg_count a WHERE a.value > 0 AND c.shifts <= a.value * 0.75), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.duty_low_participation()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.duty_low_participation() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.duty_low_participation()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.duty_low_participation() TO authenticated, service_role'; END IF; END $g$;
GRANT SELECT ON public.duty_schedule_editors TO service_role;
