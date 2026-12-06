
-- Documentos privados de propostas e contratos dos leads, com auditoria por registro imutável.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS proposal_status text;
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_proposal_status_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_proposal_status_check
  CHECK (proposal_status IS NULL OR proposal_status IN ('formalizada','aceita','contraproposta','caida'));
CREATE TABLE IF NOT EXISTS public.lead_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK (kind IN ('proposal','owner_signed_proposal','contract')),
 storage_path text NOT NULL UNIQUE,
 file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
 uploaded_by uuid NOT NULL REFERENCES auth.users(id) DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lead_documents_lead_idx ON public.lead_documents(lead_id, kind, created_at DESC);
ALTER TABLE public.lead_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_documents FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.lead_documents TO authenticated;
DROP POLICY IF EXISTS lead_documents_access ON public.lead_documents;
CREATE POLICY lead_documents_access ON public.lead_documents FOR SELECT TO authenticated
 USING (EXISTS (SELECT 1 FROM public.leads l WHERE l.id=lead_id));
DROP POLICY IF EXISTS lead_documents_upload ON public.lead_documents;
CREATE POLICY lead_documents_upload ON public.lead_documents FOR INSERT TO authenticated
 WITH CHECK (uploaded_by = (SELECT auth.uid()) AND
  EXISTS (SELECT 1 FROM public.leads l WHERE l.id=lead_id));

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('lead-documents','lead-documents',false,26214400,
 ARRAY['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp']::text[])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS lead_documents_storage_insert ON storage.objects;
CREATE POLICY lead_documents_storage_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
 bucket_id='lead-documents'
 AND (storage.foldername(name))[1]=(SELECT auth.uid())::text
 AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id::text=(storage.foldername(name))[2])
);
DROP POLICY IF EXISTS lead_documents_storage_read ON storage.objects;
CREATE POLICY lead_documents_storage_read ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id='lead-documents' AND (
  (storage.foldername(name))[1]=(SELECT auth.uid())::text
  OR EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.storage_path=storage.objects.name)
 )
);
DROP POLICY IF EXISTS lead_documents_storage_delete_own ON storage.objects;
CREATE POLICY lead_documents_storage_delete_own ON storage.objects FOR DELETE TO authenticated USING (
 bucket_id='lead-documents' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text
 AND NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.storage_path=storage.objects.name)
);

-- Uma linha de metadados só é válida se o usuário carregou um objeto real na pasta desse lead.
CREATE OR REPLACE FUNCTION public.check_lead_document_upload()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
 IF NEW.uploaded_by IS DISTINCT FROM (SELECT auth.uid()) THEN
   RAISE EXCEPTION 'Documento deve ser enviado pelo próprio usuário.';
 END IF;
 IF NEW.storage_path NOT LIKE (SELECT auth.uid())::text || '/' || NEW.lead_id::text || '/%' THEN
   RAISE EXCEPTION 'Caminho do documento inválido.';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM storage.objects o
   WHERE o.bucket_id='lead-documents' AND o.name=NEW.storage_path
     AND o.owner_id=(SELECT auth.uid())::text
 ) THEN RAISE EXCEPTION 'Arquivo privado não localizado. Faça o upload antes de registrar.'; END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS lead_documents_upload_guard ON public.lead_documents;
CREATE TRIGGER lead_documents_upload_guard BEFORE INSERT ON public.lead_documents
 FOR EACH ROW EXECUTE FUNCTION public.check_lead_document_upload();

-- Todos os caminhos (drag, select, API e automações) obedecem à mesma guarda.
CREATE OR REPLACE FUNCTION public.leads_require_transaction_docs()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.stage IS DISTINCT FROM OLD.stage THEN
   IF NEW.stage = 'proposal' AND NOT EXISTS (
     SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='proposal'
   ) THEN RAISE EXCEPTION 'Para avançar à proposta, anexe a proposta do imóvel.'; END IF;
   IF NEW.stage = 'won' AND (
      NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='contract')
      OR NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='owner_signed_proposal')
   ) THEN RAISE EXCEPTION 'Para fechar, anexe o contrato e a proposta assinada pelo proprietário.'; END IF;
 END IF;
 IF NEW.proposal_status = 'aceita' AND
   (TG_OP='INSERT' OR NEW.proposal_status IS DISTINCT FROM OLD.proposal_status)
   AND NOT EXISTS (
     SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='owner_signed_proposal'
   )
 THEN RAISE EXCEPTION 'Para aceitar a proposta, anexe a assinatura do proprietário.'; END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS leads_transaction_document_guard ON public.leads;
CREATE TRIGGER leads_transaction_document_guard BEFORE INSERT OR UPDATE OF stage,proposal_status ON public.leads
 FOR EACH ROW EXECUTE FUNCTION public.leads_require_transaction_docs();
NOTIFY pgrst,'reload schema';
