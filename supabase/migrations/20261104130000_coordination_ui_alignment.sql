-- Alinha o banco (coordenação por corretor, modelo "broker") ao que as telas de captação e venda gravam.
-- Só adiciona colunas e um gatilho; nada é removido ou reescrito. A identidade da coordenação continua sendo
-- coordinator_broker_id; o nome é uma cópia do momento da atribuição, para o histórico não mudar se o corretor for renomeado.
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS coordinator_name_snapshot text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS coordinator_name_snapshot text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS capture_id uuid REFERENCES public.property_captures(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS coordinator_overridden boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS coordinator_override_reason text;
CREATE INDEX IF NOT EXISTS sales_capture_id_idx ON public.sales(capture_id);

CREATE OR REPLACE FUNCTION public.set_coordinator_name_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.coordinator_broker_id IS NULL THEN
    NEW.coordinator_name_snapshot := NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.coordinator_broker_id IS DISTINCT FROM OLD.coordinator_broker_id OR NEW.coordinator_name_snapshot IS NULL THEN
    SELECT b.name::text INTO NEW.coordinator_name_snapshot FROM public.brokers b WHERE b.id = NEW.coordinator_broker_id;
  END IF;
  RETURN NEW;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.set_coordinator_name_snapshot()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_coordinator_name_snapshot() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

DROP TRIGGER IF EXISTS set_capture_coordinator_name_snapshot ON public.property_captures;
CREATE TRIGGER set_capture_coordinator_name_snapshot BEFORE INSERT OR UPDATE OF coordinator_broker_id ON public.property_captures FOR EACH ROW EXECUTE FUNCTION public.set_coordinator_name_snapshot();
DROP TRIGGER IF EXISTS set_sale_coordinator_name_snapshot ON public.sales;
CREATE TRIGGER set_sale_coordinator_name_snapshot BEFORE INSERT OR UPDATE OF coordinator_broker_id, capture_id ON public.sales FOR EACH ROW EXECUTE FUNCTION public.set_coordinator_name_snapshot();

-- Regras de negócio da venda ligada a uma captação: herda a coordenação da captação, a menos que o gestor
-- a altere manualmente com um motivo. O nome do gatilho começa com "a_" para rodar antes dos demais.
CREATE OR REPLACE FUNCTION public.sale_inherit_capture_coordinator()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  captured uuid;
BEGIN
  IF NEW.capture_id IS NULL THEN
    NEW.coordinator_overridden := false;
    NEW.coordinator_override_reason := NULL;
    RETURN NEW;
  END IF;
  IF NOT NEW.coordinator_overridden THEN
    SELECT c.coordinator_broker_id INTO captured FROM public.property_captures c WHERE c.id = NEW.capture_id;
    NEW.coordinator_broker_id := captured;
    NEW.coordinator_override_reason := NULL;
  ELSE
    IF (SELECT auth.uid()) IS NOT NULL AND NOT public.is_admin((SELECT auth.uid())) THEN
      RAISE EXCEPTION 'Somente o gestor pode alterar manualmente a coordenação de uma venda ligada a uma captação.';
    END IF;
    IF NULLIF(btrim(COALESCE(NEW.coordinator_override_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Informe o motivo da alteração manual da coordenação.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.sale_inherit_capture_coordinator()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sale_inherit_capture_coordinator() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS a_sale_inherit_capture_coordinator ON public.sales;
CREATE TRIGGER a_sale_inherit_capture_coordinator BEFORE INSERT OR UPDATE OF capture_id, coordinator_broker_id, coordinator_overridden, coordinator_override_reason ON public.sales FOR EACH ROW EXECUTE FUNCTION public.sale_inherit_capture_coordinator();

-- Linhas que já tinham coordenação antes desta migração ganham o nome.
UPDATE public.property_captures c SET coordinator_name_snapshot = b.name::text FROM public.brokers b WHERE b.id = c.coordinator_broker_id AND c.coordinator_name_snapshot IS NULL;
UPDATE public.sales s SET coordinator_name_snapshot = b.name::text FROM public.brokers b WHERE b.id = s.coordinator_broker_id AND s.coordinator_name_snapshot IS NULL;

-- Índices das chaves de lead que ficavam sem cobertura (achado dos advisors).
CREATE INDEX IF NOT EXISTS lead_rental_proposals_lead_id_idx ON public.lead_rental_proposals (lead_id);
CREATE INDEX IF NOT EXISTS purchase_proposals_lead_id_idx ON public.purchase_proposals (lead_id);
CREATE INDEX IF NOT EXISTS rentals_lead_id_idx ON public.rentals (lead_id);
CREATE INDEX IF NOT EXISTS sales_lead_id_idx ON public.sales (lead_id);
NOTIFY pgrst, 'reload schema';
