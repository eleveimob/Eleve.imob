-- ELEVE: sessões diárias da roleta até meia-noite (America/Sao_Paulo)
-- e histórico mensal completo, exclusivo do gestor.
-- Seguro para executar mais de uma vez no Lovable Cloud.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =========================================================
-- 1. DATA LOCAL OFICIAL DA ROLETA
-- =========================================================

CREATE OR REPLACE FUNCTION public.attendance_local_date()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date;
$$;

-- =========================================================
-- 2. FECHAMENTO DA SESSÃO DIÁRIA
-- =========================================================

ALTER TABLE public.attendance_days
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_reason text;

CREATE INDEX IF NOT EXISTS attendance_days_date_idx
  ON public.attendance_days(attendance_date DESC);

CREATE INDEX IF NOT EXISTS attendance_entries_day_broker_idx
  ON public.attendance_entries(day_id, broker_id);

CREATE INDEX IF NOT EXISTS attendance_history_entry_changed_idx
  ON public.attendance_status_history(entry_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.close_expired_attendance_days()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected integer := 0;
  today_sp date := public.attendance_local_date();
BEGIN
  UPDATE public.attendance_days
  SET
    closed_at = coalesce(
      closed_at,
      ((attendance_date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
    ),
    closed_reason = coalesce(closed_reason, 'midnight')
  WHERE attendance_date < today_sp
    AND closed_at IS NULL;

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.close_expired_attendance_days()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.close_expired_attendance_days() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.close_expired_attendance_days()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.close_expired_attendance_days() TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 3. HISTÓRICO: ESTADO INICIAL X MUDANÇA REAL
-- =========================================================

ALTER TABLE public.attendance_status_history
  ADD COLUMN IF NOT EXISTS event_kind text NOT NULL DEFAULT 'change';

ALTER TABLE public.attendance_status_history
  DROP CONSTRAINT IF EXISTS attendance_status_history_event_kind_check;

ALTER TABLE public.attendance_status_history
  ADD CONSTRAINT attendance_status_history_event_kind_check
  CHECK (event_kind IN ('initial', 'change'));

-- O trigger antigo gravava PRESENTE no INSERT. Para dados legados,
-- transforma apenas o primeiro PRESENTE de cada entry em estado inicial.
WITH ranked AS (
  SELECT
    id,
    row_number() OVER (PARTITION BY entry_id ORDER BY changed_at, id) AS rn
  FROM public.attendance_status_history
  WHERE status = 'present'
)
UPDATE public.attendance_status_history h
SET event_kind = 'initial'
FROM ranked r
WHERE h.id = r.id
  AND r.rn = 1
  AND h.event_kind = 'change';

CREATE OR REPLACE FUNCTION public.log_attendance_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.attendance_status_history(
      entry_id,
      status,
      changed_by,
      changed_at,
      event_kind
    )
    VALUES (
      NEW.id,
      NEW.status,
      auth.uid(),
      clock_timestamp(),
      'initial'
    );
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.attendance_status_history(
      entry_id,
      status,
      changed_by,
      changed_at,
      event_kind
    )
    VALUES (
      NEW.id,
      NEW.status,
      auth.uid(),
      clock_timestamp(),
      'change'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_status_log ON public.attendance_entries;
CREATE TRIGGER attendance_status_log
AFTER INSERT OR UPDATE OF status
ON public.attendance_entries
FOR EACH ROW
EXECUTE FUNCTION public.log_attendance_status();

-- =========================================================
-- 4. SORTEIO DA SESSÃO ATUAL
-- =========================================================

CREATE OR REPLACE FUNCTION public.draw_attendance_order(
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
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode sortear a roleta.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.attendance_days
    WHERE id = _day_id
      AND attendance_date = today_sp
      AND closed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'A roleta atual não existe ou já foi encerrada à meia-noite.';
  END IF;

  SELECT
    count(*)::integer,
    count(draw_order)::integer,
    string_agg(id::text, ',' ORDER BY draw_order NULLS LAST, id)
  INTO active_count, ordered_count, previous_signature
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
        row_number() OVER (ORDER BY gen_random_uuid())::integer AS pos
      FROM public.attendance_entries
      WHERE day_id = _day_id
        AND status <> 'absent'
    )
    UPDATE public.attendance_entries e
    SET draw_order = r.pos
    FROM randomized r
    WHERE e.id = r.id;

    SELECT string_agg(id::text, ',' ORDER BY draw_order, id)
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

DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.draw_attendance_order(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.draw_attendance_order(uuid) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 5. GERA A SESSÃO DO DIA
--
-- Todos os corretores ativos recebem um registro no dia:
-- selecionado = PRESENTE; não selecionado = AUSENTE.
-- Isso torna o relatório mensal completo para toda a equipe.
-- =========================================================

CREATE OR REPLACE FUNCTION public.generate_attendance_order(
  _broker_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  clean_ids uuid[];
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode gerar a roleta.';
  END IF;

  SELECT coalesce(array_agg(b.id ORDER BY b.id), ARRAY[]::uuid[])
  INTO clean_ids
  FROM public.brokers b
  WHERE b.active = true
    AND b.id = ANY(coalesce(_broker_ids, ARRAY[]::uuid[]));

  IF cardinality(clean_ids) = 0 THEN
    RAISE EXCEPTION 'Selecione pelo menos um corretor ativo.';
  END IF;

  INSERT INTO public.attendance_days(attendance_date, created_by, closed_at, closed_reason)
  VALUES (today_sp, auth.uid(), NULL, NULL)
  ON CONFLICT (attendance_date)
  DO UPDATE SET
    created_by = coalesce(public.attendance_days.created_by, EXCLUDED.created_by),
    closed_at = NULL,
    closed_reason = NULL
  RETURNING id INTO resolved_day_id;

  -- Garante registro de presença/ausência para TODOS os corretores ativos.
  INSERT INTO public.attendance_entries(
    day_id,
    broker_id,
    status,
    updated_at
  )
  SELECT
    resolved_day_id,
    b.id,
    CASE
      WHEN b.id = ANY(clean_ids) THEN 'present'::public.attendance_status
      ELSE 'absent'::public.attendance_status
    END,
    clock_timestamp()
  FROM public.brokers b
  WHERE b.active = true
  ON CONFLICT (day_id, broker_id) DO NOTHING;

  -- Ausente que foi selecionado novamente retorna como presente.
  -- Em visita/atendimento selecionado permanece no status real.
  UPDATE public.attendance_entries
  SET
    status = 'present',
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND broker_id = ANY(clean_ids)
    AND status = 'absent';

  -- Quem deixou de ser selecionado passa a ausente.
  UPDATE public.attendance_entries
  SET
    status = 'absent',
    draw_order = NULL,
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND NOT (broker_id = ANY(clean_ids))
    AND status <> 'absent';

  PERFORM public.draw_attendance_order(resolved_day_id);
  RETURN resolved_day_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.generate_attendance_order(uuid[]) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.generate_attendance_order(uuid[]) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 6. ALTERAÇÃO DE STATUS SOMENTE NA ROLETA ATUAL
-- =========================================================

CREATE OR REPLACE FUNCTION public.update_attendance_status(
  _entry_id uuid,
  _status public.attendance_status
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode alterar o status da roleta.';
  END IF;

  UPDATE public.attendance_entries e
  SET
    status = _status,
    draw_order = CASE WHEN _status = 'absent' THEN NULL ELSE e.draw_order END,
    updated_at = clock_timestamp()
  FROM public.attendance_days d
  WHERE e.id = _entry_id
    AND d.id = e.day_id
    AND d.attendance_date = today_sp
    AND d.closed_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro da roleta atual não encontrado.';
  END IF;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.update_attendance_status(uuid, public.attendance_status)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_attendance_status(uuid, public.attendance_status) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_attendance_status(uuid, public.attendance_status)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_attendance_status(uuid, public.attendance_status) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 7. RETORNO DO AUSENTE À FILA ATUAL
-- =========================================================

CREATE OR REPLACE FUNCTION public.restore_attendance_entry(
  _entry_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  current_status public.attendance_status;
  next_position integer;
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode retornar um corretor à roleta.';
  END IF;

  SELECT e.day_id, e.status
  INTO resolved_day_id, current_status
  FROM public.attendance_entries e
  JOIN public.attendance_days d ON d.id = e.day_id
  WHERE e.id = _entry_id
    AND d.attendance_date = today_sp
    AND d.closed_at IS NULL
  FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro da roleta atual não encontrado ou já encerrado.';
  END IF;

  IF current_status <> 'absent' THEN
    RETURN;
  END IF;

  SELECT coalesce(max(draw_order), 0) + 1
  INTO next_position
  FROM public.attendance_entries
  WHERE day_id = resolved_day_id
    AND status <> 'absent';

  UPDATE public.attendance_entries
  SET
    status = 'present',
    draw_order = next_position,
    updated_at = clock_timestamp()
  WHERE id = _entry_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.restore_attendance_entry(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.restore_attendance_entry(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.restore_attendance_entry(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.restore_attendance_entry(uuid) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 8. SNAPSHOT EXCLUSIVO DA ROLETA ATUAL
-- As bolinhas nunca recebem eventos de outra sessão/dia.
-- =========================================================

CREATE OR REPLACE FUNCTION public.get_today_attendance_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  today_sp date := public.attendance_local_date();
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
    'day', (
      SELECT jsonb_build_object(
        'id', d.id,
        'attendance_date', d.attendance_date,
        'drawn_at', d.drawn_at,
        'closed_at', d.closed_at
      )
      FROM public.attendance_days d
      WHERE d.id = resolved_day_id
    ),
    'entries', coalesce((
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
    ), '[]'::jsonb),
    'history', coalesce((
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
      JOIN public.attendance_entries e ON e.id = h.entry_id
      WHERE e.day_id = resolved_day_id
    ), '[]'::jsonb)
  );
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_today_attendance_snapshot() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_today_attendance_snapshot() TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 9. RELATÓRIO MENSAL COMPLETO
-- =========================================================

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
      coalesce(
        (
          SELECT h.status::text
          FROM public.attendance_status_history h
          WHERE h.entry_id = e.id
            AND h.event_kind = 'initial'
          ORDER BY h.changed_at, h.id
          LIMIT 1
        ),
        e.status::text
      ) AS initial_status,
      coalesce((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
      ), 0) AS change_count,
      coalesce((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'visit'
      ), 0) AS visit_count,
      coalesce((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'service'
      ), 0) AS service_count,
      coalesce((
        SELECT count(*)::integer
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status = 'absent'
      ), 0) AS absent_change_count,
      EXISTS (
        SELECT 1
        FROM public.attendance_status_history h
        WHERE h.entry_id = e.id
          AND h.event_kind = 'change'
          AND h.status IN ('present', 'visit', 'service')
      ) AS returned_or_active,
      coalesce((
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
      coalesce(sum(ef.visit_count), 0)::integer AS visits,
      coalesce(sum(ef.service_count), 0)::integer AS services,
      count(ef.entry_id) FILTER (
        WHERE ef.initial_status = 'absent'
           OR ef.final_status = 'absent'
           OR ef.absent_change_count > 0
      )::integer AS absence_days,
      count(ef.entry_id) FILTER (WHERE ef.draw_order = 1)::integer AS first_positions,
      coalesce(sum(ef.change_count), 0)::integer AS status_changes
    FROM scoped_brokers b
    LEFT JOIN entry_facts ef ON ef.broker_id = b.id
    GROUP BY b.id, b.name, b.photo_url
  ),
  daily AS (
    SELECT
      md.attendance_date,
      md.drawn_at,
      md.closed_at,
      coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'broker_id', b.id,
            'broker_name', b.name,
            'photo_url', b.photo_url,
            'draw_order', ef.draw_order,
            'initial_status', coalesce(ef.initial_status, 'not_registered'),
            'final_status', coalesce(ef.final_status, 'not_registered'),
            'updated_at', ef.updated_at,
            'changes', coalesce(ef.changes, '[]'::jsonb)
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
    'summary', coalesce((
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
    'daily_history', coalesce((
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

DO $g$ BEGIN IF to_regprocedure('public.attendance_monthly_report_json(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.attendance_monthly_report_json(integer, integer) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.attendance_monthly_report_json(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.attendance_monthly_report_json(integer, integer) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 10. CONFIRMAÇÃO
-- =========================================================

SELECT 'ROLETA DIARIA E HISTORICO MENSAL INSTALADOS COM SUCESSO' AS resultado;
