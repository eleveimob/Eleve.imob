-- ELEVE: leitura da biblioteca documental somente para contas autenticadas e aprovadas.
-- Arthur continua com acesso administrativo global; corretores aprovados podem consultar/baixar.

DROP POLICY IF EXISTS "document files authenticated read" ON public.document_files;
CREATE POLICY "document files authenticated read"
ON public.document_files
FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);

DROP POLICY IF EXISTS "eleve documents authenticated select" ON storage.objects;
CREATE POLICY "eleve documents authenticated select"
ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'eleve-documents' AND (public.is_admin() OR public.current_broker_id() IS NOT NULL));
