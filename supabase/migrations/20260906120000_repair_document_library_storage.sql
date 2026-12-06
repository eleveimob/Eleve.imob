-- Reparo idempotente da biblioteca documental.
-- O upload do frontend agora usa envio por partes quando necessário, mas o bucket
-- também precisa existir e aceitar objetos de tamanho compatível.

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

GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_files TO authenticated;
