-- Corrige a assinatura do corretor feita pelo aplicativo.
--
-- A migration 20261024040028 trocou as políticas do bucket
-- broker-authorization-signatures por "somente admin". Com isso:
--   * o celular (link de assinatura, sem login) não conseguia mais enviar o PNG;
--   * o próprio corretor logado não conseguia salvar a assinatura desenhada na tela;
-- e a geração do link de autorização ficava bloqueada ("cadastre a assinatura").
--
-- Esta migration devolve o acesso, mas de forma restrita:
--   * gestor (is_admin) continua com acesso total ao bucket;
--   * corretor aprovado lê/grava somente a própria pasta (<broker_id>/...);
--   * quem abre o link do celular só grava o arquivo daquele link específico,
--     enquanto o link estiver pendente e dentro da validade.

UPDATE storage.buckets
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/png']::text[]
WHERE id = 'broker-authorization-signatures';

-- O bucket de assinaturas deixa de fazer parte da política genérica "somente admin".
DROP POLICY IF EXISTS "eleve_staff_private_files_select" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_insert" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_update" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_delete" ON storage.objects;

CREATE POLICY "eleve_staff_private_files_select" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents','capture-authorizations','system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = ANY (ARRAY['eleve-documents','capture-authorizations','system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents','capture-authorizations','system-backups']) AND public.is_admin())
WITH CHECK (bucket_id = ANY (ARRAY['eleve-documents','capture-authorizations','system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents','capture-authorizations','system-backups']) AND public.is_admin());

-- Gestor + corretor na própria pasta.
DROP POLICY IF EXISTS "eleve_broker_signature_select" ON storage.objects;
CREATE POLICY "eleve_broker_signature_select" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text)
);

DROP POLICY IF EXISTS "eleve_broker_signature_insert" ON storage.objects;
CREATE POLICY "eleve_broker_signature_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text)
);

DROP POLICY IF EXISTS "eleve_broker_signature_update" ON storage.objects;
CREATE POLICY "eleve_broker_signature_update" ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text)
)
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text)
);

DROP POLICY IF EXISTS "eleve_broker_signature_delete" ON storage.objects;
CREATE POLICY "eleve_broker_signature_delete" ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'broker-authorization-signatures'
  AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text)
);

-- Celular com link pendente (com ou sem login): grava somente o arquivo daquele link.
-- A checagem é uma função SECURITY DEFINER porque o papel anon não lê broker_signature_links.
CREATE OR REPLACE FUNCTION public.broker_signature_link_allows_path(_name text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.broker_signature_links l
    WHERE l.status = 'pending'
      AND l.expires_at > now()
      AND _name = l.broker_id::text || '/link-' || l.short_code || '.png'
  );
$function$;
DO $g$ BEGIN IF to_regprocedure('public.broker_signature_link_allows_path(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.broker_signature_link_allows_path(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.broker_signature_link_allows_path(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.broker_signature_link_allows_path(text) TO anon, authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "eleve_broker_signature_link_insert" ON storage.objects;
CREATE POLICY "eleve_broker_signature_link_insert" ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND public.broker_signature_link_allows_path(name)
);

-- O arquivo do link é único por link (sem sobrescrever), então o celular não precisa
-- de leitura nem de UPDATE no bucket. A confirmação passa a validar o arquivo do link.
CREATE OR REPLACE FUNCTION public.submit_broker_signature_link(_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  normalized_code text := upper(trim(_code));
  resolved_broker_id uuid;
  link_status text;
  link_expires timestamptz;
  expected_path text;
BEGIN
  SELECT broker_id, status, expires_at
  INTO resolved_broker_id, link_status, link_expires
  FROM public.broker_signature_links
  WHERE short_code = normalized_code
  FOR UPDATE;

  IF resolved_broker_id IS NULL THEN
    RAISE EXCEPTION 'Link de assinatura não encontrado.';
  END IF;

  IF link_status <> 'pending' THEN
    RAISE EXCEPTION 'Esta assinatura já foi salva anteriormente.';
  END IF;

  IF link_expires < now() THEN
    RAISE EXCEPTION 'Este link expirou. Gere um novo link no computador.';
  END IF;

  expected_path := resolved_broker_id::text || '/link-' || normalized_code || '.png';

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'broker-authorization-signatures'
      AND name = expected_path
  ) THEN
    RAISE EXCEPTION 'O envio da assinatura ainda não foi concluído.';
  END IF;

  UPDATE public.brokers
  SET authorization_signature_path = expected_path,
      authorization_signature_updated_at = now()
  WHERE id = resolved_broker_id;

  UPDATE public.broker_signature_links
  SET status = 'submitted', submitted_at = now()
  WHERE short_code = normalized_code;
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.submit_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_broker_signature_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_broker_signature_link(text) TO anon, authenticated'; END IF; END $g$;
