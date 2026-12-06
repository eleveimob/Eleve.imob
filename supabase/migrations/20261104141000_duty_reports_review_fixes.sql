-- Ajustes da revisão independente da frente Gerências/plantão (tudo com CREATE OR REPLACE; nenhum dado é alterado).
--  1. O relatório só vale para a escala MAIS RECENTE que cobre a data (a mesma regra do card do corretor e do resumo da gerência).
--  2. Conversões tolerantes: uma chave de escala mal formada não derruba mais o resumo da gerência inteiro.
--  3. "Sem lançamento" só para plantões de dias que já passaram; o plantão de hoje continua "agendado" até o dia acabar.
--  4. O autor do atendimento não muda e o horário do atendimento precisa ser do dia do plantão.

CREATE OR REPLACE FUNCTION public.safe_uuid(_value text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
BEGIN
  RETURN _value::uuid;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.safe_date(_value text)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
BEGIN
  RETURN _value::date;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.safe_uuid(text), public.safe_date(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.safe_uuid(text), public.safe_date(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.duty_report_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  assigned text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Vale a escala mais recente que cobre a data (a mesma que o card e a gerência enxergam).
    SELECT s.assignments ->> (NEW.location_id || '|' || NEW.duty_date::text || '|' || NEW.shift) INTO assigned
    FROM public.duty_schedules s
    WHERE NEW.duty_date BETWEEN s.start_date AND s.start_date + s.days - 1
    ORDER BY s.updated_at DESC LIMIT 1;
    IF assigned IS DISTINCT FROM NEW.broker_id::text THEN
      RAISE EXCEPTION 'Você não está escalado neste plantão.';
    END IF;
  ELSE
    IF NEW.broker_id IS DISTINCT FROM OLD.broker_id OR NEW.duty_date IS DISTINCT FROM OLD.duty_date
       OR NEW.location_id IS DISTINCT FROM OLD.location_id OR NEW.shift IS DISTINCT FROM OLD.shift THEN
      RAISE EXCEPTION 'O plantão de um relatório não pode ser trocado.';
    END IF;
    NEW.created_by := OLD.created_by;
    IF NEW.had_service IS FALSE AND EXISTS (SELECT 1 FROM public.duty_attendance_entries e WHERE e.report_id = NEW.id) THEN
      RAISE EXCEPTION 'Exclua os atendimentos lançados antes de marcar "sem atendimento".';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.duty_entry_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  report_day date;
BEGIN
  SELECT r.duty_date INTO report_day FROM public.duty_attendance_reports r WHERE r.id = NEW.report_id;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.duty_attendance_reports r WHERE r.id = NEW.report_id AND r.had_service) THEN
      RAISE EXCEPTION 'Marque que houve atendimento antes de adicionar um atendimento.';
    END IF;
    IF (SELECT count(*) FROM public.duty_attendance_entries e WHERE e.report_id = NEW.report_id) >= 100 THEN
      RAISE EXCEPTION 'Limite de 100 atendimentos por plantão.';
    END IF;
  ELSE
    IF NEW.report_id IS DISTINCT FROM OLD.report_id THEN RAISE EXCEPTION 'O atendimento não pode mudar de plantão.'; END IF;
    NEW.created_by := OLD.created_by;
    NEW.updated_at := now();
  END IF;
  -- O horário do atendimento tem que cair no dia do plantão (fuso de São Paulo).
  IF (NEW.attended_at AT TIME ZONE 'America/Sao_Paulo')::date IS DISTINCT FROM report_day THEN
    RAISE EXCEPTION 'O horário do atendimento precisa ser do dia do plantão.';
  END IF;
  RETURN NEW;
END;
$function$;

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
    SELECT s.id AS schedule_id, s.updated_at, s.locations, a.key,
           public.safe_uuid(a.value #>> '{}') AS broker_id,
           public.safe_date(split_part(a.key, '|', 2)) AS duty_date
    FROM public.duty_schedules s
    CROSS JOIN LATERAL jsonb_each(s.assignments) a
    WHERE s.start_date <= _to AND s.start_date + s.days - 1 >= _from
      AND jsonb_typeof(a.value) = 'string'
      AND a.key ~ '^[^|]+[|][0-9]{4}-[0-9]{2}-[0-9]{2}[|](morning|afternoon)$'
  ),
  parsed AS (
    SELECT DISTINCT ON (split_part(key, '|', 1), duty_date, split_part(key, '|', 3))
      schedule_id,
      split_part(key, '|', 1) AS location_id,
      duty_date,
      split_part(key, '|', 3) AS shift,
      broker_id,
      (SELECT l ->> 'name' FROM jsonb_array_elements(locations) l WHERE l ->> 'id' = split_part(key, '|', 1) LIMIT 1) AS location_name
    FROM raw
    WHERE broker_id IS NOT NULL AND duty_date IS NOT NULL
    ORDER BY split_part(key, '|', 1), duty_date, split_part(key, '|', 3), updated_at DESC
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
      WHEN s.duty_date >= today THEN 'agendado'
      ELSE 'sem_lancamento' END
  ) ORDER BY s.duty_date DESC, s.shift, b.name), '[]'::jsonb) INTO result
  FROM slots s
  JOIN public.brokers b ON b.id = s.broker_id
  LEFT JOIN public.duty_attendance_reports r
    ON r.broker_id = s.broker_id AND r.duty_date = s.duty_date AND r.location_id = s.location_id AND r.shift = s.shift;

  RETURN jsonb_build_object('from', _from, 'to', _to, 'slots', result);
END;
$function$;
NOTIFY pgrst, 'reload schema';
