-- Versão aplicada ao Supabase: 20261031193137.
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS coordinator_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS coordinator_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS property_captures_coordinator_idx ON public.property_captures(coordinator_broker_id);
CREATE INDEX IF NOT EXISTS sales_coordinator_idx ON public.sales(coordinator_broker_id);
CREATE TABLE IF NOT EXISTS public.coordination_assignment_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source text NOT NULL CHECK (source IN ('sale','capture')),
 source_id uuid NOT NULL,
 previous_broker_id uuid,
 next_broker_id uuid,
 actor uuid,
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.coordination_assignment_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coordination_assignment_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.coordination_assignment_audit TO authenticated;
DROP POLICY IF EXISTS coordination_assignment_admin_read ON public.coordination_assignment_audit;
CREATE POLICY coordination_assignment_admin_read ON public.coordination_assignment_audit FOR SELECT TO authenticated USING (public.is_admin((SELECT auth.uid())));
CREATE OR REPLACE FUNCTION public.audit_capture_coordinator()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP='INSERT' AND NEW.coordinator_broker_id IS NOT NULL
     OR TG_OP='UPDATE' AND NEW.coordinator_broker_id IS DISTINCT FROM OLD.coordinator_broker_id THEN
    INSERT INTO public.coordination_assignment_audit(source,source_id,previous_broker_id,next_broker_id,actor)
    VALUES (CASE WHEN TG_TABLE_NAME='sales' THEN 'sale' ELSE 'capture' END,NEW.id,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.coordinator_broker_id END,
      NEW.coordinator_broker_id,(SELECT auth.uid()));
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.eligible_capture_coordinators()
 RETURNS TABLE(id uuid, name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid())) OR EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status='approved'
    )
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  RETURN QUERY
    SELECT DISTINCT b.id,b.name::text FROM public.brokers b
    JOIN public.profiles p ON p.broker_id=b.id
    WHERE b.active IS TRUE AND b.archived_at IS NULL AND p.approved IS TRUE AND p.access_status='approved'
    ORDER BY b.name::text;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.validate_capture_coordinator()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.coordinator_broker_id IS NOT NULL THEN
    IF NEW.coordinator_broker_id = NEW.broker_id
      OR (to_jsonb(NEW) ? 'fifty_broker_id' AND NEW.coordinator_broker_id = NULLIF(to_jsonb(NEW)->>'fifty_broker_id','')::uuid) THEN
      RAISE EXCEPTION 'Coordenação precisa ser um captador diferente dos participantes da captação/venda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.brokers b JOIN public.profiles p ON p.broker_id=b.id
      WHERE b.id=NEW.coordinator_broker_id AND b.active IS TRUE AND b.archived_at IS NULL
        AND p.approved IS TRUE AND p.access_status='approved'
    ) THEN
      RAISE EXCEPTION 'Selecione um coordenador com cadastro ativo e aprovado.';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'sales' AND TG_OP = 'UPDATE'
     AND NEW.coordinator_broker_id IS DISTINCT FROM OLD.coordinator_broker_id
     AND EXISTS (SELECT 1 FROM public.financial_payments fp WHERE fp.sale_id=NEW.id) THEN
     RAISE EXCEPTION 'Não altere a coordenação após gerar autorização financeira; realize ajuste formal.';
  END IF;
  RETURN NEW;
END;
$function$
;
DROP TRIGGER IF EXISTS validate_property_capture_coordinator ON public.property_captures;
CREATE TRIGGER validate_property_capture_coordinator BEFORE INSERT OR UPDATE OF coordinator_broker_id,broker_id,fifty_broker_id ON public.property_captures FOR EACH ROW EXECUTE FUNCTION public.validate_capture_coordinator();
DROP TRIGGER IF EXISTS validate_sale_coordinator ON public.sales;
CREATE TRIGGER validate_sale_coordinator BEFORE INSERT OR UPDATE OF coordinator_broker_id,broker_id,fifty_broker_id ON public.sales FOR EACH ROW EXECUTE FUNCTION public.validate_capture_coordinator();
DROP TRIGGER IF EXISTS audit_property_capture_coordinator ON public.property_captures;
CREATE TRIGGER audit_property_capture_coordinator AFTER INSERT OR UPDATE OF coordinator_broker_id ON public.property_captures FOR EACH ROW EXECUTE FUNCTION public.audit_capture_coordinator();
DROP TRIGGER IF EXISTS audit_sale_coordinator ON public.sales;
CREATE TRIGGER audit_sale_coordinator AFTER INSERT OR UPDATE OF coordinator_broker_id ON public.sales FOR EACH ROW EXECUTE FUNCTION public.audit_capture_coordinator();
DO $g$ BEGIN IF to_regprocedure('public.eligible_capture_coordinators()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eligible_capture_coordinators() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eligible_capture_coordinators()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eligible_capture_coordinators() TO authenticated'; END IF; END $g$;
DROP POLICY IF EXISTS eleve_coordinator_capture_read ON public.property_captures;
CREATE POLICY eleve_coordinator_capture_read ON public.property_captures FOR SELECT TO authenticated USING (public.has_page_access('captures',false) AND coordinator_broker_id=public.eleve_approved_broker_id());
DROP POLICY IF EXISTS eleve_coordinator_sale_read ON public.sales;
CREATE POLICY eleve_coordinator_sale_read ON public.sales FOR SELECT TO authenticated USING (public.has_page_access('sales',false) AND coordinator_broker_id=public.eleve_approved_broker_id());
NOTIFY pgrst,'reload schema';
