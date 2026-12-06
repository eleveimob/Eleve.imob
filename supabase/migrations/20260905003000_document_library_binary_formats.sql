-- ELEVE: libera formatos binários/engenharia (DWF, DWFX, DWG, DXF etc.)
-- na biblioteca privada de documentos e amplia o limite por arquivo.

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'eleve-documents',
  'eleve-documents',
  false,
  52428800,
  NULL
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 52428800,
    allowed_mime_types = NULL;

-- Reafirma as políticas para instalações em que o bucket já existia.
DROP POLICY IF EXISTS "eleve documents admin select" ON storage.objects;
CREATE POLICY "eleve documents admin select"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'eleve-documents' AND public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin insert" ON storage.objects;
CREATE POLICY "eleve documents admin insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'eleve-documents' AND public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin update" ON storage.objects;
CREATE POLICY "eleve documents admin update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'eleve-documents' AND public.is_admin())
WITH CHECK (bucket_id = 'eleve-documents' AND public.is_admin());

DROP POLICY IF EXISTS "eleve documents admin delete" ON storage.objects;
CREATE POLICY "eleve documents admin delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'eleve-documents' AND public.is_admin());

SELECT 'FORMATOS BINARIOS DA BIBLIOTECA LIBERADOS COM SUCESSO' AS resultado;
