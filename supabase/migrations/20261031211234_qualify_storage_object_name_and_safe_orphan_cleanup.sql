-- O Postgres resolve a coluna não qualificada "name" dentro da subconsulta
-- como leads.name. Usar explicitamente storage.objects.name evita a ambiguidade.
DROP POLICY IF EXISTS lead_documents_storage_insert ON storage.objects;
DROP POLICY IF EXISTS lead_documents_storage_read ON storage.objects;

CREATE POLICY lead_documents_storage_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'lead-documents'
  AND (storage.foldername(objects.name))[1] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id::text = (storage.foldername(objects.name))[2]
  )
);

CREATE POLICY lead_documents_storage_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'lead-documents'
  AND EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id::text = (storage.foldername(objects.name))[2]
  )
  AND (
    (storage.foldername(objects.name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.lead_documents d
      WHERE d.storage_path = objects.name
        AND d.lead_id::text = (storage.foldername(objects.name))[2]
    )
  )
);

-- Limpeza controlada de órfãos se o upload ocorreu mas a gravação falhou.
-- Documento associado no cadastro nunca pode ser apagado por esta política.
CREATE POLICY lead_documents_storage_cleanup
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='lead-documents'
  AND (storage.foldername(objects.name))[1] = (SELECT auth.uid())::text
  AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id::text=(storage.foldername(objects.name))[2])
  AND NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.storage_path=objects.name)
);