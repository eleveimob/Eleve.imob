-- Assinaturas privadas dos corretores usadas nas autorizações preenchidas.

ALTER TABLE public.brokers
  ADD COLUMN IF NOT EXISTS authorization_signature_path text,
  ADD COLUMN IF NOT EXISTS authorization_signature_updated_at timestamptz;

-- O corretor só pode vincular a própria assinatura. O gestor pode fazer isso
-- em nome de qualquer corretor, quando necessário.
CREATE OR REPLACE FUNCTION public.save_broker_authorization_signature_path(
  _broker_id uuid,
  _path text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.';
  END IF;

  IF _broker_id IS NULL
     OR _path IS DISTINCT FROM (_broker_id::text || '/authorization-signature.png') THEN
    RAISE EXCEPTION 'Caminho de assinatura inválido.';
  END IF;

  IF NOT public.is_admin()
     AND public.current_broker_id() IS DISTINCT FROM _broker_id THEN
    RAISE EXCEPTION 'Você só pode salvar a sua própria assinatura.';
  END IF;

  UPDATE public.brokers
  SET authorization_signature_path = _path,
      authorization_signature_updated_at = now()
  WHERE id = _broker_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.save_broker_authorization_signature_path(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.save_broker_authorization_signature_path(uuid, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_broker_authorization_signature_path(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.save_broker_authorization_signature_path(uuid, text) TO authenticated'; END IF; END $g$;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'broker-authorization-signatures',
  'broker-authorization-signatures',
  false,
  2097152,
  ARRAY['image/png']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png']::text[];

DROP POLICY IF EXISTS "broker authorization signatures select" ON storage.objects;
CREATE POLICY "broker authorization signatures select"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = public.current_broker_id()::text
  )
);

DROP POLICY IF EXISTS "broker authorization signatures insert" ON storage.objects;
CREATE POLICY "broker authorization signatures insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = public.current_broker_id()::text
  )
);

DROP POLICY IF EXISTS "broker authorization signatures update" ON storage.objects;
CREATE POLICY "broker authorization signatures update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = public.current_broker_id()::text
  )
)
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = public.current_broker_id()::text
  )
);

DROP POLICY IF EXISTS "broker authorization signatures delete" ON storage.objects;
CREATE POLICY "broker authorization signatures delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = public.current_broker_id()::text
  )
);

SELECT 'ASSINATURAS PRIVADAS DE CORRETORES INSTALADAS COM SUCESSO' AS resultado;
