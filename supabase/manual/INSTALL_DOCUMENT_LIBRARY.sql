-- ELEVE - INSTALADOR MANUAL DA BIBLIOTECA DE DOCUMENTOS
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Ele é idempotente: pode ser executado novamente sem apagar os documentos existentes.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = _user_id
      AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.document_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text,
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_files_created_at_idx
  ON public.document_files(created_at DESC);

ALTER TABLE public.document_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document files admin read" ON public.document_files;
CREATE POLICY "document files admin read"
ON public.document_files
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "document files admin insert" ON public.document_files;
CREATE POLICY "document files admin insert"
ON public.document_files
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_admin()
  AND (uploaded_by IS NULL OR uploaded_by = auth.uid())
);

DROP POLICY IF EXISTS "document files admin update" ON public.document_files;
CREATE POLICY "document files admin update"
ON public.document_files
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "document files admin delete" ON public.document_files;
CREATE POLICY "document files admin delete"
ON public.document_files
FOR DELETE
TO authenticated
USING (public.is_admin());

REVOKE ALL ON public.document_files FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_files TO authenticated;
GRANT ALL ON public.document_files TO service_role;

-- Bucket privado de documentos.
-- 50 MB por arquivo e SEM restrição de MIME, permitindo PDF, DOC/DOCX,
-- DWF, DWFX, DWG, DXF e outros formatos binários necessários à operação.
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

DROP POLICY IF EXISTS "eleve documents admin select" ON storage.objects;
CREATE POLICY "eleve documents admin select"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'eleve-documents'
  AND public.is_admin()
);

DROP POLICY IF EXISTS "eleve documents admin insert" ON storage.objects;
CREATE POLICY "eleve documents admin insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'eleve-documents'
  AND public.is_admin()
);

DROP POLICY IF EXISTS "eleve documents admin update" ON storage.objects;
CREATE POLICY "eleve documents admin update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'eleve-documents'
  AND public.is_admin()
)
WITH CHECK (
  bucket_id = 'eleve-documents'
  AND public.is_admin()
);

DROP POLICY IF EXISTS "eleve documents admin delete" ON storage.objects;
CREATE POLICY "eleve documents admin delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'eleve-documents'
  AND public.is_admin()
);

SELECT
  'BIBLIOTECA ELEVE INSTALADA' AS status,
  'eleve-documents' AS bucket,
  50 AS limite_mb,
  'DWF/DWFX/DWG/DXF liberados' AS formatos_tecnicos;
