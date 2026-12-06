-- ELEVE - ROLETA LIVE PUBLICA
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Seguro para executar novamente: o script e idempotente.

-- Objetivo:
-- 1) criar uma tabela publica e sanitizada apenas com os dados necessarios da roleta do dia;
-- 2) manter essa tabela sincronizada automaticamente com a roleta interna;
-- 3) permitir leitura anonima SOMENTE da data atual de Sao Paulo;
-- 4) habilitar atualizacoes em tempo real via Supabase Realtime.

CREATE TABLE IF NOT EXISTS public.attendance_live_snapshot (
  entry_id uuid PRIMARY KEY,
  attendance_date date NOT NULL,
  broker_name text NOT NULL,
  photo_url text,
  draw_order integer,
  status public.attendance_status NOT NULL DEFAULT 'present',
  drawn_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attendance_live_snapshot_date_order_idx
  ON public.attendance_live_snapshot(attendance_date, draw_order);

ALTER TABLE public.attendance_live_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_live_snapshot REPLICA IDENTITY FULL;

REVOKE ALL ON public.attendance_live_snapshot FROM PUBLIC;
REVOKE ALL ON public.attendance_live_snapshot FROM anon;
REVOKE ALL ON public.attendance_live_snapshot FROM authenticated;

GRANT SELECT ON public.attendance_live_snapshot TO anon;
GRANT SELECT ON public.attendance_live_snapshot TO authenticated;
GRANT ALL ON public.attendance_live_snapshot TO service_role;

DROP POLICY IF EXISTS "roleta live public today" ON public.attendance_live_snapshot;
CREATE POLICY "roleta live public today"
ON public.attendance_live_snapshot
FOR SELECT
TO anon, authenticated
USING (
  attendance_date = ((now() AT TIME ZONE 'America/Sao_Paulo')::date)
);

CREATE OR REPLACE FUNCTION public.refresh_attendance_live_entry(_entry_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.attendance_live_snapshot (
    entry_id,
    attendance_date,
    broker_name,
    photo_url,
    draw_order,
    status,
    drawn_at,
    updated_at
  )
  SELECT
    e.id,
    d.attendance_date,
    b.name,
    b.photo_url,
    e.draw_order,
    e.status,
    d.drawn_at,
    greatest(coalesce(e.updated_at, now()), coalesce(d.drawn_at, e.updated_at, now()))
  FROM public.attendance_entries e
  JOIN public.attendance_days d ON d.id = e.day_id
  JOIN public.brokers b ON b.id = e.broker_id
  WHERE e.id = _entry_id
  ON CONFLICT (entry_id) DO UPDATE SET
    attendance_date = EXCLUDED.attendance_date,
    broker_name = EXCLUDED.broker_name,
    photo_url = EXCLUDED.photo_url,
    draw_order = EXCLUDED.draw_order,
    status = EXCLUDED.status,
    drawn_at = EXCLUDED.drawn_at,
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_attendance_live_entry(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_live_entry(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_attendance_live_entry_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.attendance_live_snapshot WHERE entry_id = OLD.id;
    RETURN OLD;
  END IF;

  PERFORM public.refresh_attendance_live_entry(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_live_entry_sync ON public.attendance_entries;
CREATE TRIGGER attendance_live_entry_sync
AFTER INSERT OR UPDATE OF status, draw_order, broker_id, day_id, updated_at OR DELETE
ON public.attendance_entries
FOR EACH ROW
EXECUTE FUNCTION public.sync_attendance_live_entry_trigger();

CREATE OR REPLACE FUNCTION public.sync_attendance_live_day_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.attendance_live_snapshot s
  SET
    attendance_date = NEW.attendance_date,
    drawn_at = NEW.drawn_at,
    updated_at = now()
  WHERE s.entry_id IN (
    SELECT e.id
    FROM public.attendance_entries e
    WHERE e.day_id = NEW.id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_live_day_sync ON public.attendance_days;
CREATE TRIGGER attendance_live_day_sync
AFTER UPDATE OF attendance_date, drawn_at
ON public.attendance_days
FOR EACH ROW
EXECUTE FUNCTION public.sync_attendance_live_day_trigger();

CREATE OR REPLACE FUNCTION public.sync_attendance_live_broker_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.attendance_live_snapshot s
  SET
    broker_name = NEW.name,
    photo_url = NEW.photo_url,
    updated_at = now()
  WHERE s.entry_id IN (
    SELECT e.id
    FROM public.attendance_entries e
    WHERE e.broker_id = NEW.id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_live_broker_sync ON public.brokers;
CREATE TRIGGER attendance_live_broker_sync
AFTER UPDATE OF name, photo_url
ON public.brokers
FOR EACH ROW
EXECUTE FUNCTION public.sync_attendance_live_broker_trigger();

-- Preenche imediatamente a transmissao com a roleta de hoje, caso ela ja exista.
INSERT INTO public.attendance_live_snapshot (
  entry_id,
  attendance_date,
  broker_name,
  photo_url,
  draw_order,
  status,
  drawn_at,
  updated_at
)
SELECT
  e.id,
  d.attendance_date,
  b.name,
  b.photo_url,
  e.draw_order,
  e.status,
  d.drawn_at,
  greatest(coalesce(e.updated_at, now()), coalesce(d.drawn_at, e.updated_at, now()))
FROM public.attendance_entries e
JOIN public.attendance_days d ON d.id = e.day_id
JOIN public.brokers b ON b.id = e.broker_id
WHERE d.attendance_date = ((now() AT TIME ZONE 'America/Sao_Paulo')::date)
ON CONFLICT (entry_id) DO UPDATE SET
  attendance_date = EXCLUDED.attendance_date,
  broker_name = EXCLUDED.broker_name,
  photo_url = EXCLUDED.photo_url,
  draw_order = EXCLUDED.draw_order,
  status = EXCLUDED.status,
  drawn_at = EXCLUDED.drawn_at,
  updated_at = now();

-- Garante que a tabela participe do Supabase Realtime sem falhar se ja estiver adicionada.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'attendance_live_snapshot'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_live_snapshot';
  END IF;
END $$;

SELECT
  'ROLETA LIVE INSTALADA' AS status,
  '/roleta-live' AS link_publico,
  'anonimo + tempo real' AS acesso;
