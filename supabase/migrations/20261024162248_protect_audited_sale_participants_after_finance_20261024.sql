CREATE OR REPLACE FUNCTION public.protect_sale_participants_after_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (
   OLD.broker_id IS DISTINCT FROM NEW.broker_id
   OR OLD.fifty_broker_id IS DISTINCT FROM NEW.fifty_broker_id
   OR OLD.is_fifty IS DISTINCT FROM NEW.is_fifty
   OR OLD.seller_partner_ids IS DISTINCT FROM NEW.seller_partner_ids
   OR OLD.captor_broker_ids IS DISTINCT FROM NEW.captor_broker_ids
   OR OLD.manager_broker_ids IS DISTINCT FROM NEW.manager_broker_ids
 ) AND EXISTS (
   SELECT 1 FROM public.financial_payments WHERE sale_id=OLD.id
 ) THEN
   RAISE EXCEPTION 'Esta venda já possui autorização financeira. Desfaça a autorização pelo fluxo auditado antes de alterar seus participantes.';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_protect_sale_participants_after_payment ON public.sales;
CREATE TRIGGER trg_protect_sale_participants_after_payment
BEFORE UPDATE OF broker_id,fifty_broker_id,is_fifty,seller_partner_ids,captor_broker_ids,manager_broker_ids
ON public.sales FOR EACH ROW EXECUTE FUNCTION public.protect_sale_participants_after_payment();
DO $g$ BEGIN IF to_regprocedure('public.protect_sale_participants_after_payment()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.protect_sale_participants_after_payment() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
