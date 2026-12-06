-- ELEVE: reparo definitivo da biblioteca de documentos.
-- Script idempotente e autossuficiente para ambientes em que alguma migration
-- anterior da biblioteca não tenha sido aplicada corretamente.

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

DO $g$ BEGIN IF to_regprocedure('public.is_admin(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.is_admin(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO service_role'; END IF; END $g$;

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
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "document files admin delete" ON public.document_files;
CREATE POLICY "document files admin delete"
ON public.document_files FOR DELETE TO authenticated
USING (public.is_admin());

REVOKE ALL ON public.document_files FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_files TO authenticated;
GRANT ALL ON public.document_files TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('eleve-documents', 'eleve-documents', false, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 52428800;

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

CREATE OR REPLACE FUNCTION public.ensure_document_library()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('eleve-documents', 'eleve-documents', false, 52428800)
  ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 52428800;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.ensure_document_library()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ensure_document_library() TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.ensure_document_library()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ensure_document_library() TO service_role'; END IF; END $g$;

SELECT 'BIBLIOTECA ELEVE REPARADA COM SUCESSO' AS resultado;
