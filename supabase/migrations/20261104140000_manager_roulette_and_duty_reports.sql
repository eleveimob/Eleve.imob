-- Gerências: números da roleta só da equipe, relatório de atendimentos do plantão e resumo de plantões da equipe.
-- Tudo aditivo. A única mudança em dado existente é restringir a leitura da roleta pelo Gerente à própria equipe.

/* ------------------------------------------------------------------------- 1. Roleta: o gerente só lê a própria equipe */

-- Antes, o gerente lia a roleta de TODOS os corretores (escopo "all"). Agora lê só as linhas dos corretores da equipe
-- (eleve_team_broker_ids). Gestor, secretária e jurídico continuam como estavam.
DROP POLICY IF EXISTS eleve_staff_attendance_entries_read ON public.attendance_entries;
CREATE POLICY eleve_staff_attendance_entries_read ON public.attendance_entries FOR SELECT TO authenticated
  USING (
    public.eleve_role() <> 'corretor'
    AND public.eleve_role_can('attendance')
    AND (public.eleve_role() <> 'gerente' OR broker_id = ANY (public.eleve_team_broker_ids()))
  );

UPDATE public.rbac_role_pages SET scope = 'team' WHERE role = 'gerente' AND page_key = 'attendance' AND scope <> 'team';

/* ------------------------------------------------------------------------- 2. Números da roleta por período */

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

/* ------------------------------------------------------------------------- 3. Relatório de atendimentos do plantão */

CREATE TABLE IF NOT EXISTS public.duty_attendance_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid REFERENCES public.duty_schedules(id) ON DELETE SET NULL,
  duty_date date NOT NULL,
  location_id text NOT NULL CHECK (char_length(location_id) BETWEEN 1 AND 80),
  shift text NOT NULL CHECK (shift IN ('morning', 'afternoon')),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  had_service boolean NOT NULL,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT duty_attendance_reports_slot_unique UNIQUE (broker_id, duty_date, location_id, shift)
);
CREATE INDEX IF NOT EXISTS duty_attendance_reports_date_idx ON public.duty_attendance_reports (duty_date);
CREATE INDEX IF NOT EXISTS duty_attendance_reports_schedule_idx ON public.duty_attendance_reports (schedule_id);

CREATE TABLE IF NOT EXISTS public.duty_attendance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.duty_attendance_reports(id) ON DELETE CASCADE,
  attended_at timestamptz NOT NULL DEFAULT now(),
  client_label text CHECK (client_label IS NULL OR char_length(client_label) <= 80),
  interest text CHECK (interest IS NULL OR char_length(interest) <= 80),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS duty_attendance_entries_report_idx ON public.duty_attendance_entries (report_id);

ALTER TABLE public.duty_attendance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duty_attendance_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.duty_attendance_reports, public.duty_attendance_entries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.duty_attendance_reports, public.duty_attendance_entries TO authenticated;

CREATE OR REPLACE FUNCTION public.duty_report_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- O corretor só relata um plantão em que está escalado de verdade.
    IF NOT EXISTS (
      SELECT 1 FROM public.duty_schedules s
      WHERE NEW.duty_date BETWEEN s.start_date AND s.start_date + s.days - 1
        AND s.assignments ->> (NEW.location_id || '|' || NEW.duty_date::text || '|' || NEW.shift) = NEW.broker_id::text
    ) THEN
      RAISE EXCEPTION 'Você não está escalado neste plantão.';
    END IF;
  ELSE
    IF NEW.broker_id IS DISTINCT FROM OLD.broker_id OR NEW.duty_date IS DISTINCT FROM OLD.duty_date
       OR NEW.location_id IS DISTINCT FROM OLD.location_id OR NEW.shift IS DISTINCT FROM OLD.shift THEN
      RAISE EXCEPTION 'O plantão de um relatório não pode ser trocado.';
    END IF;
    IF NEW.had_service IS FALSE AND EXISTS (SELECT 1 FROM public.duty_attendance_entries e WHERE e.id IS NOT NULL AND e.report_id = NEW.id) THEN
      RAISE EXCEPTION 'Exclua os atendimentos lançados antes de marcar "sem atendimento".';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.duty_report_guard()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.duty_report_guard() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS duty_report_guard ON public.duty_attendance_reports;
CREATE TRIGGER duty_report_guard BEFORE INSERT OR UPDATE ON public.duty_attendance_reports FOR EACH ROW EXECUTE FUNCTION public.duty_report_guard();

CREATE OR REPLACE FUNCTION public.duty_entry_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = NEW.report_id AND r.had_service) THEN
      RAISE EXCEPTION 'Marque que houve atendimento antes de adicionar um atendimento.';
    END IF;
    IF (SELECT count(*) FROM public.duty_attendance_entries e WHERE e.report_id = NEW.report_id) >= 100 THEN
      RAISE EXCEPTION 'Limite de 100 atendimentos por plantão.';
    END IF;
  ELSE
    IF NEW.report_id IS DISTINCT FROM OLD.report_id THEN RAISE EXCEPTION 'O atendimento não pode mudar de plantão.'; END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.duty_entry_guard()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.duty_entry_guard() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS duty_entry_guard ON public.duty_attendance_entries;
CREATE TRIGGER duty_entry_guard BEFORE INSERT OR UPDATE ON public.duty_attendance_entries FOR EACH ROW EXECUTE FUNCTION public.duty_entry_guard();

-- Relatórios: o corretor lê e escreve só os próprios, só no dia do plantão; o gerente lê só a equipe; o gestor tudo.
DROP POLICY IF EXISTS duty_reports_admin ON public.duty_attendance_reports;
CREATE POLICY duty_reports_admin ON public.duty_attendance_reports FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS duty_reports_own_read ON public.duty_attendance_reports;
CREATE POLICY duty_reports_own_read ON public.duty_attendance_reports FOR SELECT TO authenticated
  USING (broker_id = public.eleve_my_broker_id());

DROP POLICY IF EXISTS duty_reports_own_insert ON public.duty_attendance_reports;
CREATE POLICY duty_reports_own_insert ON public.duty_attendance_reports FOR INSERT TO authenticated
  WITH CHECK (
    broker_id = public.eleve_my_broker_id()
    AND created_by = (SELECT auth.uid())
    AND duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
  );

DROP POLICY IF EXISTS duty_reports_own_update ON public.duty_attendance_reports;
CREATE POLICY duty_reports_own_update ON public.duty_attendance_reports FOR UPDATE TO authenticated
  USING (broker_id = public.eleve_my_broker_id() AND duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  WITH CHECK (broker_id = public.eleve_my_broker_id() AND duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date);

DROP POLICY IF EXISTS duty_reports_own_delete ON public.duty_attendance_reports;
CREATE POLICY duty_reports_own_delete ON public.duty_attendance_reports FOR DELETE TO authenticated
  USING (broker_id = public.eleve_my_broker_id() AND duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date);

DROP POLICY IF EXISTS duty_reports_team_read ON public.duty_attendance_reports;
CREATE POLICY duty_reports_team_read ON public.duty_attendance_reports FOR SELECT TO authenticated
  USING (public.eleve_role() = 'gerente' AND public.eleve_role_can('dashboard') AND broker_id = ANY (public.eleve_team_broker_ids()));

-- Atendimentos: herdam a visibilidade do relatório (a subconsulta já passa pelo RLS dele).
DROP POLICY IF EXISTS duty_entries_admin ON public.duty_attendance_entries;
CREATE POLICY duty_entries_admin ON public.duty_attendance_entries FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS duty_entries_read ON public.duty_attendance_entries;
CREATE POLICY duty_entries_read ON public.duty_attendance_entries FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = report_id));

DROP POLICY IF EXISTS duty_entries_own_insert ON public.duty_attendance_entries;
CREATE POLICY duty_entries_own_insert ON public.duty_attendance_entries FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = report_id
      AND r.broker_id = public.eleve_my_broker_id() AND r.duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  );

DROP POLICY IF EXISTS duty_entries_own_update ON public.duty_attendance_entries;
CREATE POLICY duty_entries_own_update ON public.duty_attendance_entries FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = report_id
      AND r.broker_id = public.eleve_my_broker_id() AND r.duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date))
  WITH CHECK (EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = report_id
      AND r.broker_id = public.eleve_my_broker_id() AND r.duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date));

DROP POLICY IF EXISTS duty_entries_own_delete ON public.duty_attendance_entries;
CREATE POLICY duty_entries_own_delete ON public.duty_attendance_entries FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = report_id
      AND r.broker_id = public.eleve_my_broker_id() AND r.duty_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date));

/* ------------------------------------------------------------------------- 4. Plantões da equipe no período */

-- Cada plantão escalado (dia, local, turno) dos corretores da equipe, com o que foi lançado.
-- Plantão de data futura vem como "agendado"; passado ou de hoje sem relatório vem como "sem_lancamento".
CREATE OR REPLACE FUNCTION public.manager_duty_overview(_from date, _to date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  result jsonb;
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT (public.eleve_is_gestor() OR public.eleve_is_team_manager('dashboard')) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 366 THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;

  WITH raw AS (
    SELECT s.id AS schedule_id, s.updated_at, s.locations, a.key, a.value #>> '{}' AS broker_text
    FROM public.duty_schedules s
    CROSS JOIN LATERAL jsonb_each(s.assignments) a
    WHERE s.start_date <= _to AND s.start_date + s.days - 1 >= _from
      AND jsonb_typeof(a.value) = 'string'
      AND a.key ~ '^[^|]+[|][0-9]{4}-[0-9]{2}-[0-9]{2}[|](morning|afternoon)$'
      AND (a.value #>> '{}') ~ '^[0-9a-fA-F-]{36}$'
  ),
  parsed AS (
    SELECT DISTINCT ON (split_part(key, '|', 1), split_part(key, '|', 2), split_part(key, '|', 3))
      schedule_id,
      split_part(key, '|', 1) AS location_id,
      split_part(key, '|', 2)::date AS duty_date,
      split_part(key, '|', 3) AS shift,
      broker_text::uuid AS broker_id,
      (SELECT l ->> 'name' FROM jsonb_array_elements(locations) l WHERE l ->> 'id' = split_part(key, '|', 1) LIMIT 1) AS location_name
    FROM raw
    ORDER BY split_part(key, '|', 1), split_part(key, '|', 2), split_part(key, '|', 3), updated_at DESC
  ),
  slots AS (
    SELECT p.* FROM parsed p
    WHERE p.duty_date BETWEEN _from AND _to
      AND (public.eleve_is_gestor() OR p.broker_id = ANY (public.eleve_team_broker_ids()))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'duty_date', s.duty_date,
    'location_id', s.location_id,
    'location_name', COALESCE(s.location_name, s.location_id),
    'shift', s.shift,
    'broker_id', s.broker_id,
    'broker_name', b.name,
    'report_id', r.id,
    'had_service', r.had_service,
    'entries_count', COALESCE((SELECT count(*) FROM public.duty_attendance_entries e WHERE e.report_id = r.id), 0),
    'status', CASE
      WHEN r.id IS NOT NULL AND r.had_service THEN 'com_atendimento'
      WHEN r.id IS NOT NULL THEN 'sem_atendimento'
      WHEN s.duty_date > today THEN 'agendado'
      ELSE 'sem_lancamento' END
  ) ORDER BY s.duty_date DESC, s.shift, b.name), '[]'::jsonb) INTO result
  FROM slots s
  JOIN public.brokers b ON b.id = s.broker_id
  LEFT JOIN public.duty_attendance_reports r
    ON r.broker_id = s.broker_id AND r.duty_date = s.duty_date AND r.location_id = s.location_id AND r.shift = s.shift;

  RETURN jsonb_build_object('from', _from, 'to', _to, 'slots', result);
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.manager_duty_overview(date, date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_duty_overview(date, date) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_duty_overview(date, date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_duty_overview(date, date) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
