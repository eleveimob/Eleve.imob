-- ELEVE: impede que eventos de uma roleta anterior apareçam na roleta atual.
-- O vínculo por entry_id continua existindo, mas a leitura agora exige também
-- que changed_at pertença à mesma data local (America/Sao_Paulo) da sessão.
-- Seguro para executar mais de uma vez no Lovable Cloud.

CREATE OR REPLACE FUNCTION public.get_today_attendance_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  today_sp date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode consultar a roleta.';
  END IF;

  SELECT d.id
  INTO resolved_day_id
  FROM public.attendance_days d
  WHERE d.attendance_date = today_sp
    AND d.closed_at IS NULL
  LIMIT 1;

  IF resolved_day_id IS NULL THEN
    RETURN jsonb_build_object(
      'day', NULL,
      'entries', '[]'::jsonb,
      'history', '[]'::jsonb
    );
  END IF;

  RETURN jsonb_build_object(
    'day',
      (
        SELECT jsonb_build_object(
          'id', d.id,
          'attendance_date', d.attendance_date,
          'drawn_at', d.drawn_at,
          'closed_at', d.closed_at
        )
        FROM public.attendance_days d
        WHERE d.id = resolved_day_id
      ),

    'entries',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', e.id,
              'day_id', e.day_id,
              'broker_id', e.broker_id,
              'draw_order', e.draw_order,
              'status', e.status,
              'updated_at', e.updated_at
            )
            ORDER BY
              CASE WHEN e.status = 'absent' THEN 1 ELSE 0 END,
              e.draw_order NULLS LAST,
              e.updated_at DESC
          )
          FROM public.attendance_entries e
          WHERE e.day_id = resolved_day_id
        ),
        '[]'::jsonb
      ),

    'history',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', h.id,
              'entry_id', h.entry_id,
              'status', h.status,
              'changed_at', h.changed_at,
              'event_kind', h.event_kind
            )
            ORDER BY h.changed_at DESC
          )
          FROM public.attendance_status_history h
          JOIN public.attendance_entries e
            ON e.id = h.entry_id
          JOIN public.attendance_days d
            ON d.id = e.day_id
          WHERE e.day_id = resolved_day_id
            AND d.attendance_date = today_sp
            AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date
        ),
        '[]'::jsonb
      )
  );
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.get_today_attendance_snapshot()
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.get_today_attendance_snapshot()
TO authenticated, service_role'; END IF; END $g$;

-- Reforça o relatório mensal: cada evento só pertence ao dia cuja data local
-- coincide com a attendance_date da roleta. Eventos legados fora dessa janela
-- deixam de contaminar o dia seguinte sem serem apagados do banco.
CREATE OR REPLACE FUNCTION public.attendance_monthly_report_json(
  _year integer,
  _month integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  month_start date;
  next_month_start date;
  report jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode consultar o histórico mensal da roleta.';
  END IF;

  IF _year < 2020 OR _year > 2100 OR _month < 1 OR _month > 12 THEN
    RAISE EXCEPTION 'Mês ou ano inválido.';
  END IF;

  month_start := make_date(_year, _month, 1);
  next_month_start := (month_start + interval '1 month')::date;

  WITH month_days AS (
    SELECT d.id, d.attendance_date, d.drawn_at, d.closed_at
    FROM public.attendance_days d
    WHERE d.attendance_date >= month_start
      AND d.attendance_date < next_month_start
  ),
  scoped_brokers AS (
    SELECT DISTINCT b.id, b.name, b.photo_url, b.active
    FROM public.brokers b
    WHERE b.active = true
       OR EXISTS (
         SELECT 1
         FROM public.attendance_entries e
         JOIN month_days md ON md.id = e.day_id
         WHERE e.broker_id = b.id
       )
  ),
  entry_facts AS (
    SELECT
      e.id AS entry_id,
      e.day_id,
      e.broker_id,
      e.draw_order,
      e.status::text AS final_status,
      e.updated_at,
      md.attendance_date,

      COALESCE(
        (
          SELECT h.status::text
          FROM public.attendance_status_history h
          WHERE h.entry_id = e.id
            AND h.event_kind = 'initial'
            AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
          ORDER BY h.changed_at, h.id
          LIMIT 1
        ),
        e.status::text
      ) AS initial_status,

      COALESCE((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ), 0) AS change_count,

      COALESCE((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'visit'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ), 0) AS visit_count,

      COALESCE((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'service'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ), 0) AS service_count,

      COALESCE((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'absent'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ), 0) AS absent_change_count,

      EXISTS (
        SELECT 1
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status IN ('present', 'visit', 'service')
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ) AS returned_or_active,

      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'status', h.status,
            'changed_at', h.changed_at
          )
          ORDER BY h.changed_at
        )
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = md.attendance_date
      ), '[]'::jsonb) AS changes

    FROM public.attendance_entries e
    JOIN month_days md ON md.id = e.day_id
  ),
  broker_summary AS (
    SELECT
      b.id AS broker_id,
      b.name AS broker_name,
      b.photo_url,
      count(ef.entry_id)::integer AS recorded_days,
      count(ef.entry_id) FILTER (
        WHERE ef.initial_status <> 'absent'
           OR ef.final_status <> 'absent'
           OR ef.returned_or_active
      )::integer AS presence_days,
      COALESCE(sum(ef.visit_count), 0)::integer AS visits,
      COALESCE(sum(ef.service_count), 0)::integer AS services,
      count(ef.entry_id) FILTER (
        WHERE ef.initial_status = 'absent'
           OR ef.final_status = 'absent'
           OR ef.absent_change_count > 0
      )::integer AS absence_days,
      count(ef.entry_id) FILTER (WHERE ef.draw_order = 1)::integer AS first_positions,
      COALESCE(sum(ef.change_count), 0)::integer AS status_changes
    FROM scoped_brokers b
    LEFT JOIN entry_facts ef ON ef.broker_id = b.id
    GROUP BY b.id, b.name, b.photo_url
  ),
  daily AS (
    SELECT
      md.attendance_date,
      md.drawn_at,
      md.closed_at,
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'broker_id', b.id,
            'broker_name', b.name,
            'photo_url', b.photo_url,
            'draw_order', ef.draw_order,
            'initial_status', COALESCE(ef.initial_status, 'not_registered'),
            'final_status', COALESCE(ef.final_status, 'not_registered'),
            'updated_at', ef.updated_at,
            'changes', COALESCE(ef.changes, '[]'::jsonb)
          )
          ORDER BY ef.draw_order NULLS LAST, b.name
        )
        FROM scoped_brokers b
        LEFT JOIN entry_facts ef
          ON ef.broker_id = b.id
         AND ef.day_id = md.id
      ), '[]'::jsonb) AS brokers
    FROM month_days md
  )
  SELECT jsonb_build_object(
    'year', _year,
    'month', _month,
    'generated_at', now(),
    'days_count', (SELECT count(*)::integer FROM month_days),
    'summary', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'broker_id', s.broker_id,
          'broker_name', s.broker_name,
          'photo_url', s.photo_url,
          'recorded_days', s.recorded_days,
          'presence_days', s.presence_days,
          'visits', s.visits,
          'services', s.services,
          'absence_days', s.absence_days,
          'first_positions', s.first_positions,
          'status_changes', s.status_changes
        )
        ORDER BY s.broker_name
      )
      FROM broker_summary s
    ), '[]'::jsonb),
    'daily_history', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'date', d.attendance_date,
          'drawn_at', d.drawn_at,
          'closed_at', d.closed_at,
          'brokers', d.brokers
        )
        ORDER BY d.attendance_date
      )
      FROM daily d
    ), '[]'::jsonb)
  ) INTO report;

  RETURN report;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.attendance_monthly_report_json(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.attendance_monthly_report_json(integer, integer)
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.attendance_monthly_report_json(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.attendance_monthly_report_json(integer, integer)
TO authenticated, service_role'; END IF; END $g$;

SELECT 'HISTORICO DA ROLETA ISOLADO POR DATA COM SUCESSO' AS resultado;
