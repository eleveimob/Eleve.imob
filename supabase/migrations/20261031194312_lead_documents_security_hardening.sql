-- Hardening dos recursos novos: funções trigger nunca precisam de EXECUTE no navegador.
DO $g$ BEGIN IF to_regprocedure('public.audit_capture_coordinator()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.audit_capture_coordinator() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.validate_capture_coordinator()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.validate_capture_coordinator() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.check_lead_document_upload()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.check_lead_document_upload() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.leads_require_transaction_docs()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.leads_require_transaction_docs() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
-- Anexos persistidos são imutáveis. Não permitir exclusão pelo navegador;
-- inclusive o remetente antigo não pode apagar arquivo após lead mudar de responsável.
DROP POLICY IF EXISTS lead_documents_storage_delete_own ON storage.objects;
DROP POLICY IF EXISTS lead_documents_storage_read ON storage.objects;
CREATE POLICY lead_documents_storage_read ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id='lead-documents'
 AND EXISTS (
   SELECT 1 FROM public.leads l
   WHERE l.id::text=(storage.foldername(name))[2]
 )
 AND (
  (storage.foldername(name))[1]=(SELECT auth.uid())::text
  OR EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.storage_path=storage.objects.name)
 )
);
CREATE INDEX IF NOT EXISTS lead_documents_uploaded_by_idx ON public.lead_documents(uploaded_by);
CREATE INDEX IF NOT EXISTS goal_change_audit_actor_idx ON public.goal_change_audit(actor);
-- Um negócio com proposta 'caída' nunca pode permanecer/avançar como fechado.
CREATE OR REPLACE FUNCTION public.leads_guard_failed_proposal()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
 IF NEW.stage='won' AND NEW.proposal_status='caida' THEN
   RAISE EXCEPTION 'Proposta que caiu não pode constar como negócio fechado.';
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS leads_guard_failed_proposal ON public.leads;
CREATE TRIGGER leads_guard_failed_proposal BEFORE INSERT OR UPDATE OF stage,proposal_status ON public.leads
 FOR EACH ROW EXECUTE FUNCTION public.leads_guard_failed_proposal();
DO $g$ BEGIN IF to_regprocedure('public.leads_guard_failed_proposal()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.leads_guard_failed_proposal() FROM PUBLIC, anon, authenticated'; END IF; END $g$;