-- ELEVE: corrige a roleta de atendimento, historico de status e retorno de ausentes.
-- Seguro para executar mais de uma vez no Lovable Cloud.

-- =========================================================
-- 1. AUTORIDADE UNICA DO GESTOR
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = _user_id
      AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  );
$$;

-- =========================================================
-- 2. HISTORICO: REGISTRA APENAS MUDANCA REAL DE STATUS
-- =========================================================

CREATE OR REPLACE FUNCTION public.log_attendance_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.attendance_status_history(
      entry_id,
      status,
      changed_by,
      changed_at
    )
    VALUES (
      NEW.id,
      NEW.status,
      auth.uid(),
      clock_timestamp()
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_status_log
ON public.attendance_entries;

CREATE TRIGGER attendance_status_log
AFTER UPDATE OF status
ON public.attendance_entries
FOR EACH ROW
EXECUTE FUNCTION public.log_attendance_status();

-- =========================================================
-- 3. SORTEIO ALEATORIO
--
-- Usa gen_random_uuid() como chave aleatoria para cada participante.
-- Nao altera updated_at dos corretores ao apenas sortear a ordem.
-- Se houver uma ordem anterior completa e o novo sorteio sair
-- exatamente igual, sorteia novamente para evitar a falsa impressao
-- de que a roleta ficou travada.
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
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode sortear a roleta.';
  END IF;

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

  -- Uma assinatura anterior so vale quando todos ja possuíam posicao.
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

DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.draw_attendance_order(uuid)
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.draw_attendance_order(uuid)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 4. GERA A EQUIPE DO DIA SEM RESETAR STATUS REAIS
--
-- - corretor novo entra PRESENTE;
-- - corretor que ja esta EM VISITA/ATENDIMENTO permanece assim;
-- - corretor AUSENTE selecionado novamente volta como PRESENTE;
-- - quem foi retirado da selecao passa para AUSENTE;
-- - em seguida a ordem e sorteada no banco.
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
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode gerar a roleta.';
  END IF;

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
    current_date,
    auth.uid()
  )
  ON CONFLICT (attendance_date)
  DO UPDATE SET
    created_by = coalesce(
      public.attendance_days.created_by,
      EXCLUDED.created_by
    )
  RETURNING id
  INTO resolved_day_id;

  -- Cria somente quem ainda nao existe no dia.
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

  -- Se um ausente foi selecionado novamente no painel, volta como presente.
  -- Status EM VISITA e ATENDIMENTO nao sao resetados.
  UPDATE public.attendance_entries
  SET
    status = 'present',
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND broker_id = ANY(clean_ids)
    AND status = 'absent';

  -- Quem deixou de fazer parte da selecao vira ausente.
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

DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.generate_attendance_order(uuid[])
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.generate_attendance_order(uuid[])
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 5. RETORNA UM AUSENTE PARA A FILA ATUAL
--
-- O corretor retorna como PRESENTE e entra no final da fila,
-- sem alterar a ordem de quem ja estava aguardando.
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
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode retornar um corretor a roleta.';
  END IF;

  SELECT
    e.day_id,
    e.status
  INTO
    resolved_day_id,
    current_status
  FROM public.attendance_entries e
  JOIN public.attendance_days d
    ON d.id = e.day_id
  WHERE e.id = _entry_id
    AND d.attendance_date = current_date
  FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de atendimento de hoje nao encontrado.';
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

DO $g$ BEGIN IF to_regprocedure('public.restore_attendance_entry(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL
ON FUNCTION public.restore_attendance_entry(uuid)
FROM PUBLIC'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.restore_attendance_entry(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.restore_attendance_entry(uuid)
TO authenticated, service_role'; END IF; END $g$;

SELECT
  'ROLETA ALEATORIA, HISTORICO E RETORNO DE AUSENTES INSTALADOS COM SUCESSO'
AS resultado;
