-- ELEVE: autoatendimento de "login" na Roleta Live Tablet antes do sorteio,
-- e sorteio automático às 09:30 (America/Sao_Paulo) quando o gestor ainda não
-- gerou a roleta manualmente. Seguro para executar mais de uma vez.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- =========================================================
-- 1. REGISTRO DE "LOGIN" (CHECK-IN) NO TABLET, ANTES DO SORTEIO
-- =========================================================

CREATE TABLE IF NOT EXISTS public.attendance_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkin_date date NOT NULL,
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  checked_in_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(checkin_date, broker_id)
);

CREATE INDEX IF NOT EXISTS attendance_checkins_date_idx
  ON public.attendance_checkins(checkin_date);

ALTER TABLE public.attendance_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_checkins FROM PUBLIC;
REVOKE ALL ON public.attendance_checkins FROM anon;
REVOKE ALL ON public.attendance_checkins FROM authenticated;
GRANT ALL ON public.attendance_checkins TO service_role;

-- Registro das tentativas de senha, só para conter força bruta no RPC público.
CREATE TABLE IF NOT EXISTS public.attendance_checkin_attempts (
  id bigserial PRIMARY KEY,
  broker_id uuid NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  success boolean NOT NULL
);

CREATE INDEX IF NOT EXISTS attendance_checkin_attempts_broker_idx
  ON public.attendance_checkin_attempts(broker_id, attempted_at DESC);

ALTER TABLE public.attendance_checkin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_checkin_attempts FROM PUBLIC;
REVOKE ALL ON public.attendance_checkin_attempts FROM anon;
REVOKE ALL ON public.attendance_checkin_attempts FROM authenticated;
GRANT ALL ON public.attendance_checkin_attempts TO service_role;

-- =========================================================
-- 2. ESPELHO PÚBLICO: TODO CORRETOR ATIVO, COM STATUS DE CHECK-IN
--
-- Uma linha por corretor (não por dia). "checkin_date" guarda a última
-- data em que ele fez check-in; o cliente compara com o dia atual em
-- America/Sao_Paulo para saber se conta para o sorteio de hoje, sem
-- precisar de nenhuma rotina de reset à meia-noite.
-- =========================================================

CREATE TABLE IF NOT EXISTS public.attendance_checkin_snapshot (
  broker_id uuid PRIMARY KEY REFERENCES public.brokers(id) ON DELETE CASCADE,
  broker_name text NOT NULL,
  photo_url text,
  checkin_date date,
  checked_in_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.attendance_checkin_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_checkin_snapshot REPLICA IDENTITY FULL;

REVOKE ALL ON public.attendance_checkin_snapshot FROM PUBLIC;
REVOKE ALL ON public.attendance_checkin_snapshot FROM anon;
REVOKE ALL ON public.attendance_checkin_snapshot FROM authenticated;
GRANT SELECT ON public.attendance_checkin_snapshot TO anon;
GRANT SELECT ON public.attendance_checkin_snapshot TO authenticated;
GRANT ALL ON public.attendance_checkin_snapshot TO service_role;

DROP POLICY IF EXISTS "checkin snapshot public read active brokers"
ON public.attendance_checkin_snapshot;

CREATE POLICY "checkin snapshot public read active brokers"
ON public.attendance_checkin_snapshot
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.brokers b
    WHERE b.id = attendance_checkin_snapshot.broker_id
      AND b.active
  )
);

CREATE OR REPLACE FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.attendance_checkin_snapshot (broker_id, broker_name, photo_url, updated_at)
  VALUES (NEW.id, NEW.name, NEW.photo_url, now())
  ON CONFLICT (broker_id) DO UPDATE SET
    broker_name = EXCLUDED.broker_name,
    photo_url = EXCLUDED.photo_url,
    updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_checkin_snapshot_broker_sync
ON public.brokers;

CREATE TRIGGER attendance_checkin_snapshot_broker_sync
AFTER INSERT OR UPDATE OF name, photo_url, active
ON public.brokers
FOR EACH ROW
EXECUTE FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger();

INSERT INTO public.attendance_checkin_snapshot (broker_id, broker_name, photo_url, updated_at)
SELECT id, name, photo_url, now()
FROM public.brokers
WHERE active
ON CONFLICT (broker_id) DO UPDATE SET
  broker_name = EXCLUDED.broker_name,
  photo_url = EXCLUDED.photo_url,
  updated_at = now();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'attendance_checkin_snapshot'
     ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_checkin_snapshot';
  END IF;
END $$;

-- =========================================================
-- 3. RPC PÚBLICO DO TABLET: "LOGAR" COM A SENHA DA PRÓPRIA CONTA
--
-- Reaproveita a senha real do corretor (a mesma do login do app),
-- verificada diretamente contra auth.users via pgcrypto — sem nunca
-- criar uma sessão autenticada no tablet compartilhado.
-- =========================================================

CREATE OR REPLACE FUNCTION public.checkin_attendance_kiosk(
  _broker_id uuid,
  _password text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
  already_drawn boolean;
  matched_user_id uuid;
  recent_failures integer;
BEGIN
  PERFORM public.close_expired_attendance_days();

  DELETE FROM public.attendance_checkin_attempts
  WHERE attempted_at < clock_timestamp() - interval '1 day';

  SELECT EXISTS (
    SELECT 1 FROM public.attendance_days
    WHERE attendance_date = today_sp
      AND drawn_at IS NOT NULL
  ) INTO already_drawn;

  IF already_drawn THEN
    RAISE EXCEPTION 'A roleta de hoje já foi sorteada.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _broker_id AND active) THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  SELECT count(*) INTO recent_failures
  FROM public.attendance_checkin_attempts
  WHERE broker_id = _broker_id
    AND success = false
    AND attempted_at > clock_timestamp() - interval '5 minutes';

  IF recent_failures >= 8 THEN
    RAISE EXCEPTION 'Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente.';
  END IF;

  SELECT p.id INTO matched_user_id
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.broker_id = _broker_id
    AND p.approved = true
    AND u.encrypted_password IS NOT NULL
    AND u.encrypted_password = crypt(_password, u.encrypted_password)
  LIMIT 1;

  INSERT INTO public.attendance_checkin_attempts (broker_id, success)
  VALUES (_broker_id, matched_user_id IS NOT NULL);

  IF matched_user_id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.attendance_checkins (checkin_date, broker_id, checked_in_at)
  VALUES (today_sp, _broker_id, clock_timestamp())
  ON CONFLICT (checkin_date, broker_id) DO UPDATE SET
    checked_in_at = EXCLUDED.checked_in_at;

  UPDATE public.attendance_checkin_snapshot
  SET checkin_date = today_sp,
      checked_in_at = clock_timestamp(),
      updated_at = now()
  WHERE broker_id = _broker_id;

  RETURN true;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.checkin_attendance_kiosk(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.checkin_attendance_kiosk(uuid, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.checkin_attendance_kiosk(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.checkin_attendance_kiosk(uuid, text) TO anon, authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 4. EXTRAI A LÓGICA DE SORTEIO/GERAÇÃO PARA FUNÇÕES INTERNAS
--
-- draw_attendance_order() e generate_attendance_order() continuam
-- exigindo is_admin() para uso pelo gestor. As novas funções internas
-- (prefixo "_") contêm a mesma lógica sem essa checagem, para serem
-- chamadas pelo sorteio automático (que roda via pg_cron, sem sessão
-- de usuário autenticado).
-- =========================================================

CREATE OR REPLACE FUNCTION public._draw_attendance_order_core(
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

DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public._draw_attendance_order_core(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public._draw_attendance_order_core(uuid) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.draw_attendance_order(
  _day_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode sortear a roleta.';
  END IF;

  PERFORM public._draw_attendance_order_core(_day_id);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.draw_attendance_order(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.draw_attendance_order(uuid) TO authenticated, service_role'; END IF; END $g$;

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
    current_date,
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

CREATE OR REPLACE FUNCTION public.generate_attendance_order(
  _broker_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode gerar a roleta.';
  END IF;

  RETURN public._generate_attendance_order_core(_broker_ids, auth.uid());
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.generate_attendance_order(uuid[]) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.generate_attendance_order(uuid[]) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 5. SORTEIO AUTOMÁTICO ÀS 09:30 (America/Sao_Paulo)
--
-- Roda a cada 5 minutos via pg_cron. Só age quando:
--   - já passou das 09:30 no horário de Brasília;
--   - a roleta de hoje ainda não foi sorteada (nem manualmente);
--   - existe pelo menos um corretor com check-in feito hoje.
-- Se o gestor gerar manualmente depois (a qualquer hora), o sorteio
-- manual sempre roda de novo e prevalece.
-- =========================================================

CREATE OR REPLACE FUNCTION public.auto_draw_attendance_if_due()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
  now_sp time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  already_drawn boolean;
  checkin_ids uuid[];
BEGIN
  PERFORM public.close_expired_attendance_days();

  IF now_sp < time '09:30:00' THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.attendance_days
    WHERE attendance_date = today_sp
      AND drawn_at IS NOT NULL
  ) INTO already_drawn;

  IF already_drawn THEN
    RETURN;
  END IF;

  SELECT coalesce(array_agg(DISTINCT c.broker_id), ARRAY[]::uuid[])
  INTO checkin_ids
  FROM public.attendance_checkins c
  JOIN public.brokers b ON b.id = c.broker_id AND b.active
  WHERE c.checkin_date = today_sp;

  IF cardinality(checkin_ids) = 0 THEN
    RETURN;
  END IF;

  PERFORM public._generate_attendance_order_core(checkin_ids, NULL);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.auto_draw_attendance_if_due() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.auto_draw_attendance_if_due()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.auto_draw_attendance_if_due() TO service_role'; END IF; END $g$;

SELECT cron.unschedule('eleve-auto-draw-attendance')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'eleve-auto-draw-attendance');

SELECT cron.schedule(
  'eleve-auto-draw-attendance',
  '*/5 * * * *',
  $$SELECT public.auto_draw_attendance_if_due();$$
);

SELECT 'CHECK-IN NA ROLETA LIVE TABLET E SORTEIO AUTOMATICO AS 09:30 INSTALADOS COM SUCESSO' AS resultado;
