-- Aviso de lead Fifty: o banco registra quando os participantes foram incluídos (no cadastro ou depois),
-- para avisar cada participante uma vez. Leads antigos ficam sem data e não geram aviso retroativo.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS fifty_at timestamptz;

CREATE OR REPLACE FUNCTION public.lead_touch_fifty_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NOT NEW.is_fifty OR coalesce(cardinality(NEW.fifty_broker_ids), 0) = 0 THEN
    NEW.fifty_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.fifty_at := now();
  ELSIF NOT OLD.is_fifty OR NOT (NEW.fifty_broker_ids <@ coalesce(OLD.fifty_broker_ids, '{}'::uuid[])) THEN
    NEW.fifty_at := now();
  ELSE
    NEW.fifty_at := OLD.fifty_at;
  END IF;
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.lead_touch_fifty_at()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.lead_touch_fifty_at() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

DROP TRIGGER IF EXISTS leads_fifty_at ON public.leads;
CREATE TRIGGER leads_fifty_at BEFORE INSERT OR UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.lead_touch_fifty_at();
