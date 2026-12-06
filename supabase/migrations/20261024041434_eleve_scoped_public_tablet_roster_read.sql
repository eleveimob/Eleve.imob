-- Exibir no tablet apenas nomes, fotos e estado da roleta.
-- Nunca abrir a tabela brokers nem detalhes privados ao público.
ALTER TABLE public.attendance_checkin_snapshot
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
  INSERT INTO public.attendance_checkin_snapshot
      (broker_id,broker_name,photo_url,active,updated_at)
  VALUES(NEW.id,NEW.name,NEW.photo_url,NEW.active,now())
  ON CONFLICT(broker_id) DO UPDATE SET broker_name=EXCLUDED.broker_name,
       photo_url=EXCLUDED.photo_url,active=EXCLUDED.active,updated_at=now();
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.sync_attendance_checkin_snapshot_broker_trigger()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.sync_attendance_checkin_snapshot_broker_trigger() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
UPDATE public.attendance_checkin_snapshot s
  SET active=b.active FROM public.brokers b WHERE b.id=s.broker_id;

GRANT SELECT ON public.attendance_live_snapshot TO anon,authenticated;
GRANT SELECT ON public.attendance_checkin_snapshot TO anon,authenticated;
DROP POLICY IF EXISTS eleve_tablet_today_read ON public.attendance_live_snapshot;
CREATE POLICY eleve_tablet_today_read ON public.attendance_live_snapshot
FOR SELECT TO anon,authenticated
USING(attendance_date=((now() AT TIME ZONE 'America/Sao_Paulo')::date));

DROP POLICY IF EXISTS eleve_tablet_active_roster_read ON public.attendance_checkin_snapshot;
CREATE POLICY eleve_tablet_active_roster_read ON public.attendance_checkin_snapshot
FOR SELECT TO anon,authenticated USING(active IS TRUE);
