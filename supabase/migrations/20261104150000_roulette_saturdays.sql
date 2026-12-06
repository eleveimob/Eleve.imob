-- Roleta da equipe: acrescenta a quantidade de sábados em que cada corretor esteve na roleta (presente, visita ou atendimento).
-- Mesma função, mesma segurança; só ganha o campo saturday_days. Aditivo.

CREATE OR REPLACE FUNCTION public.manager_roulette_stats(_from date, _to date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  result jsonb;
  total_days integer;
BEGIN
  IF NOT (public.eleve_is_gestor() OR public.eleve_is_team_manager('attendance')) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 366 THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;

  SELECT count(*)::integer INTO total_days FROM public.attendance_days d WHERE d.attendance_date BETWEEN _from AND _to;

  WITH scope AS (
    SELECT b.id, b.name, b.photo_url
    FROM public.brokers b
    WHERE b.active AND b.archived_at IS NULL
      AND (public.eleve_is_gestor() OR b.id = ANY (public.eleve_team_broker_ids()))
  ),
  days AS (
    SELECT d.id, d.attendance_date FROM public.attendance_days d WHERE d.attendance_date BETWEEN _from AND _to
  ),
  facts AS (
    SELECT
      e.broker_id,
      d.attendance_date,
      e.draw_order,
      e.status::text AS final_status,
      COALESCE((SELECT h.status::text FROM public.attendance_status_history h
        WHERE h.entry_id = e.id AND h.event_kind = 'initial' ORDER BY h.changed_at, h.id LIMIT 1), e.status::text) AS initial_status,
      (SELECT count(*) FROM public.attendance_status_history h
        WHERE h.entry_id = e.id AND h.event_kind = 'change' AND h.status = 'visit'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date)::integer AS visit_count,
      (SELECT count(*) FROM public.attendance_status_history h
        WHERE h.entry_id = e.id AND h.event_kind = 'change' AND h.status = 'service'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date)::integer AS service_count,
      (SELECT count(*) FROM public.attendance_status_history h
        WHERE h.entry_id = e.id AND h.event_kind = 'change' AND h.status = 'absent'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date)::integer AS absent_changes,
      EXISTS (SELECT 1 FROM public.attendance_status_history h
        WHERE h.entry_id = e.id AND h.event_kind = 'change' AND h.status IN ('present', 'visit', 'service')
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date) AS returned_or_active
    FROM public.attendance_entries e
    JOIN days d ON d.id = e.day_id
    WHERE e.broker_id IN (SELECT id FROM scope)
  ),
  per_broker AS (
    SELECT
      f.broker_id,
      count(*)::integer AS recorded_days,
      count(*) FILTER (WHERE f.initial_status <> 'absent' OR f.final_status <> 'absent' OR f.returned_or_active)::integer AS presence_days,
      count(*) FILTER (WHERE f.initial_status = 'absent' OR f.final_status = 'absent' OR f.absent_changes > 0)::integer AS absence_days,
      COALESCE(sum(f.visit_count), 0)::integer AS visits,
      COALESCE(sum(f.service_count), 0)::integer AS services,
      count(*) FILTER (WHERE (f.initial_status <> 'absent' OR f.final_status <> 'absent' OR f.returned_or_active) AND EXTRACT(ISODOW FROM f.attendance_date) = 6)::integer AS saturday_days,
      count(*) FILTER (WHERE f.draw_order = 1)::integer AS first_positions,
      round(avg(f.draw_order)::numeric, 1) AS avg_position
    FROM facts f GROUP BY f.broker_id
  ),
  checkins AS (
    SELECT c.broker_id, count(*)::integer AS total
    FROM public.attendance_checkins c
    WHERE c.checkin_date BETWEEN _from AND _to AND c.broker_id IN (SELECT id FROM scope)
    GROUP BY c.broker_id
  ),
  requests AS (
    SELECT r.broker_id,
      count(*)::integer AS total,
      count(*) FILTER (WHERE r.decision = 'pending')::integer AS pending,
      count(*) FILTER (WHERE r.decision = 'approved')::integer AS approved,
      count(*) FILTER (WHERE r.decision = 'rejected')::integer AS rejected
    FROM public.attendance_status_requests r
    WHERE (r.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN _from AND _to AND r.broker_id IN (SELECT id FROM scope)
    GROUP BY r.broker_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'broker_id', s.id,
    'broker_name', s.name,
    'photo_url', s.photo_url,
    'team_names', (SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM public.management_team_members m
                    JOIN public.management_teams t ON t.id = m.team_id AND t.active WHERE m.broker_id = s.id),
    'recorded_days', COALESCE(p.recorded_days, 0),
    'presence_days', COALESCE(p.presence_days, 0),
    'absence_days', COALESCE(p.absence_days, 0),
    'visits', COALESCE(p.visits, 0),
    'services', COALESCE(p.services, 0),
    'saturday_days', COALESCE(p.saturday_days, 0),
    'first_positions', COALESCE(p.first_positions, 0),
    'avg_position', p.avg_position,
    'checkins', COALESCE(c.total, 0),
    'requests_total', COALESCE(q.total, 0),
    'requests_pending', COALESCE(q.pending, 0),
    'requests_approved', COALESCE(q.approved, 0),
    'requests_rejected', COALESCE(q.rejected, 0)
  ) ORDER BY s.name), '[]'::jsonb) INTO result
  FROM scope s
  LEFT JOIN per_broker p ON p.broker_id = s.id
  LEFT JOIN checkins c ON c.broker_id = s.id
  LEFT JOIN requests q ON q.broker_id = s.id;

  RETURN jsonb_build_object('from', _from, 'to', _to, 'days_count', total_days, 'brokers', result);
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.manager_roulette_stats(date, date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_roulette_stats(date, date) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_roulette_stats(date, date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_roulette_stats(date, date) TO authenticated'; END IF; END $g$;
