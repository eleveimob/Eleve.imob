-- Anexo da autorização diretamente na captação manual.
-- Execute este arquivo no SQL Editor do Supabase antes de usar o upload no sistema.

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_file_path text,
  ADD COLUMN IF NOT EXISTS authorization_file_name text,
  ADD COLUMN IF NOT EXISTS authorization_file_mime_type text,
  ADD COLUMN IF NOT EXISTS authorization_file_size bigint;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'capture-authorizations',
  'capture-authorizations',
  false,
  20971520,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 20971520,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

DROP POLICY IF EXISTS "capture authorizations manager select" ON storage.objects;
CREATE POLICY "capture authorizations manager select"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager insert" ON storage.objects;
CREATE POLICY "capture authorizations manager insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager update" ON storage.objects;
CREATE POLICY "capture authorizations manager update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin())
WITH CHECK (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager delete" ON storage.objects;
CREATE POLICY "capture authorizations manager delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin());

SELECT 'UPLOAD DE AUTORIZAÇÃO DE CAPTAÇÃO INSTALADO COM SUCESSO' AS resultado;
