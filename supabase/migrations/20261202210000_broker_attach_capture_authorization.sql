-- O corretor anexa a autorização ao registrar a captação manualmente: só na própria captação e só quando ainda não há
-- autorização. Ele não ganha UPDATE na tabela; a ligação do arquivo passa pela função abaixo.
CREATE OR REPLACE FUNCTION public.can_attach_capture_authorization(_capture_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.has_page_access('captures', true) AND EXISTS (
    SELECT 1 FROM public.property_captures c
     WHERE c.id::text = _capture_id AND c.broker_id = public.current_broker_id()
       AND c.authorization_file_path IS NULL AND c.authorization_link_id IS NULL
       AND c.approval_status IN ('pending', 'approved'))
$$;
DO $g$ BEGIN IF to_regprocedure('public.can_attach_capture_authorization(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_attach_capture_authorization(text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_attach_capture_authorization(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_attach_capture_authorization(text) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS capture_authorization_own_insert ON storage.objects;
CREATE POLICY capture_authorization_own_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'capture-authorizations' AND public.can_attach_capture_authorization((storage.foldername(name))[1]));

CREATE OR REPLACE FUNCTION public.attach_own_capture_authorization(_capture_id uuid, _path text, _name text, _mime text, _size bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.can_attach_capture_authorization(_capture_id::text) THEN
    RAISE EXCEPTION 'Só é possível anexar autorização na sua própria captação que ainda não tem uma.';
  END IF;
  IF _mime IS NULL OR _mime NOT IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
     OR _size IS NULL OR _size <= 0 OR _size > 20 * 1024 * 1024 THEN
    RAISE EXCEPTION 'Envie uma autorização em PDF, JPG, PNG ou WEBP de até 20 MB.';
  END IF;
  IF NOT starts_with(coalesce(_path, ''), _capture_id::text || '/') OR NOT EXISTS (
       SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'capture-authorizations' AND o.name = _path) THEN
    RAISE EXCEPTION 'Arquivo da autorização não encontrado.';
  END IF;
  UPDATE public.property_captures
     SET authorization_file_path = _path, authorization_file_name = left(_name, 200),
         authorization_file_mime_type = _mime, authorization_file_size = _size
   WHERE id = _capture_id;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.attach_own_capture_authorization(uuid, text, text, text, bigint)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.attach_own_capture_authorization(uuid, text, text, text, bigint) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.attach_own_capture_authorization(uuid, text, text, text, bigint)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.attach_own_capture_authorization(uuid, text, text, text, bigint) TO authenticated'; END IF; END $g$;
