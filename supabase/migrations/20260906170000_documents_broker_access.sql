-- ELEVE: Documentos disponíveis para usuários aprovados.
-- Corretores podem consultar/baixar documentos; somente Arthur permanece com gestão do acervo.

ALTER TABLE public.document_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document files admin read" ON public.document_files;
DROP POLICY IF EXISTS "document files authenticated read" ON public.document_files;
CREATE POLICY "document files authenticated read"
ON public.document_files
FOR SELECT TO authenticated
USING (true);

DROP POLICY IF EXISTS "document files admin insert" ON public.document_files;
CREATE POLICY "document files admin insert"
ON public.document_files
FOR INSERT TO authenticated
WITH CHECK (public.is_admin() AND (uploaded_by IS NULL OR uploaded_by = auth.uid()));

DROP POLICY IF EXISTS "document files admin update" ON public.document_files;
CREATE POLICY "document files admin update"
ON public.document_files
FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "document files admin delete" ON public.document_files;
CREATE POLICY "document files admin delete"
ON public.document_files
FOR DELETE TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin select" ON storage.objects;
DROP POLICY IF EXISTS "eleve documents authenticated select" ON storage.objects;
CREATE POLICY "eleve documents authenticated select"
ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'eleve-documents');

DROP POLICY IF EXISTS "eleve documents admin insert" ON storage.objects;
CREATE POLICY "eleve documents admin insert"
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'eleve-documents' AND public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin update" ON storage.objects;
CREATE POLICY "eleve documents admin update"
ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'eleve-documents' AND public.is_admin())
WITH CHECK (bucket_id = 'eleve-documents' AND public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin delete" ON storage.objects;
CREATE POLICY "eleve documents admin delete"
ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'eleve-documents' AND public.is_admin());
