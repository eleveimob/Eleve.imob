CREATE OR REPLACE FUNCTION public.refresh_attendance_live_entry(_entry_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.attendance_live_snapshot (
    entry_id, attendance_date, broker_name, photo_url, draw_order, status, drawn_at, updated_at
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
CREATE OR REPLACE FUNCTION public.sync_attendance_live_day_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.attendance_live_snapshot s
  SET attendance_date = NEW.attendance_date, drawn_at = NEW.drawn_at, updated_at = now()
  WHERE s.entry_id IN (
    SELECT e.id FROM public.attendance_entries e WHERE e.day_id = NEW.id
  );
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.sync_attendance_live_broker_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.attendance_live_snapshot s
  SET broker_name = NEW.name, photo_url = NEW.photo_url, updated_at = now()
  WHERE s.entry_id IN (
    SELECT e.id FROM public.attendance_entries e WHERE e.broker_id = NEW.id
  );
  RETURN NEW;
END;
$$;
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

-- Derivados de tabelas privadas; a sincronização é escrita somente pelo trigger.
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='attendance_live_entry_sync' AND tgrelid='public.attendance_entries'::regclass) THEN
 CREATE TRIGGER attendance_live_entry_sync AFTER INSERT OR UPDATE OF status, draw_order, broker_id, day_id, updated_at OR DELETE
 ON public.attendance_entries FOR EACH ROW EXECUTE FUNCTION public.sync_attendance_live_entry_trigger();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='attendance_live_day_sync' AND tgrelid='public.attendance_days'::regclass) THEN
 CREATE TRIGGER attendance_live_day_sync AFTER UPDATE OF attendance_date, drawn_at
 ON public.attendance_days FOR EACH ROW EXECUTE FUNCTION public.sync_attendance_live_day_trigger();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='attendance_live_broker_sync' AND tgrelid='public.brokers'::regclass) THEN
 CREATE TRIGGER attendance_live_broker_sync AFTER UPDATE OF name, photo_url
 ON public.brokers FOR EACH ROW EXECUTE FUNCTION public.sync_attendance_live_broker_trigger();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='attendance_checkin_snapshot_broker_sync' AND tgrelid='public.brokers'::regclass) THEN
 CREATE TRIGGER attendance_checkin_snapshot_broker_sync AFTER INSERT OR UPDATE OF name, photo_url, active
 ON public.brokers FOR EACH ROW EXECUTE FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger();
 END IF;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.refresh_attendance_live_entry(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.refresh_attendance_live_entry(uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sync_attendance_live_entry_trigger()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.sync_attendance_live_entry_trigger() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sync_attendance_live_day_trigger()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.sync_attendance_live_day_trigger() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sync_attendance_live_broker_trigger()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.sync_attendance_live_broker_trigger() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sync_attendance_checkin_snapshot_broker_trigger()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
-- Backfill somente de dados existentes, sem alterar nenhuma sessão/usuário.
INSERT INTO public.attendance_checkin_snapshot(broker_id,broker_name,photo_url,updated_at)
SELECT id,name,photo_url,now() FROM public.brokers WHERE active
ON CONFLICT (broker_id) DO UPDATE SET broker_name=EXCLUDED.broker_name,photo_url=EXCLUDED.photo_url,updated_at=now();
INSERT INTO public.attendance_live_snapshot(entry_id,attendance_date,broker_name,photo_url,draw_order,status,drawn_at,updated_at)
SELECT e.id,d.attendance_date,b.name,b.photo_url,e.draw_order,e.status,d.drawn_at,
greatest(coalesce(e.updated_at,now()),coalesce(d.drawn_at,e.updated_at,now()))
FROM public.attendance_entries e JOIN public.attendance_days d ON d.id=e.day_id JOIN public.brokers b ON b.id=e.broker_id
ON CONFLICT(entry_id) DO NOTHING;
