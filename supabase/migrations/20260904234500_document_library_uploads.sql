-- ELEVE: biblioteca persistente de documentos e uploads do gestor.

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
ON public.document_files FOR SELECT TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "document files admin insert" ON public.document_files;
CREATE POLICY "document files admin insert"
ON public.document_files FOR INSERT TO authenticated
WITH CHECK (public.is_admin() AND (uploaded_by IS NULL OR uploaded_by = auth.uid()));

DROP POLICY IF EXISTS "document files admin update" ON public.document_files;
CREATE POLICY "document files admin update"
ON public.document_files FOR UPDATE TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "document files admin delete" ON public.document_files;
CREATE POLICY "document files admin delete"
ON public.document_files FOR DELETE TO authenticated
USING (public.is_admin());

REVOKE ALL ON public.document_files FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_files TO authenticated;
GRANT ALL ON public.document_files TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('eleve-documents', 'eleve-documents', false, 26214400)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 26214400;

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

SELECT 'BIBLIOTECA DE DOCUMENTOS INSTALADA COM SUCESSO' AS resultado;
