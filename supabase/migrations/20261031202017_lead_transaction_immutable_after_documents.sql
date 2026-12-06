
-- Um mesmo lead não pode trocar venda por locação depois de carregar documentos vinculados.
-- Permite classificar pela primeira vez um lead legado sem tipo de negócio.
CREATE OR REPLACE FUNCTION public.leads_lock_transaction_after_documents()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.transaction IS NOT NULL
   AND NEW.transaction IS DISTINCT FROM OLD.transaction
   AND EXISTS(SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id) THEN
     RAISE EXCEPTION 'Este lead já possui documentos: o tipo de negócio não pode ser alterado diretamente.';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS leads_lock_transaction_after_documents ON public.leads;
CREATE TRIGGER leads_lock_transaction_after_documents BEFORE UPDATE OF transaction ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.leads_lock_transaction_after_documents();
DO $g$ BEGIN IF to_regprocedure('public.leads_lock_transaction_after_documents()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.leads_lock_transaction_after_documents() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
