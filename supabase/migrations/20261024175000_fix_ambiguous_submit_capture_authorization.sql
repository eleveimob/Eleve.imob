-- O proprietário não conseguia enviar a autorização ("Não foi possível enviar a autorização.").
--
-- Havia duas funções públicas com o mesmo nome: submit_capture_authorization(text, jsonb) e
-- submit_capture_authorization(uuid, jsonb). O app envia o código do link como texto JSON; quando
-- ele é um UUID, o PostgREST não consegue escolher entre as duas e responde HTTP 300 (ambígua).
-- A versão com UUID passa a ser interna (nome próprio, sem acesso público) e a pública é única.
DO $rename$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'submit_capture_authorization'
      AND pg_get_function_identity_arguments(p.oid) = '_link_id uuid, _payload jsonb'
  ) THEN
    ALTER FUNCTION public.submit_capture_authorization(uuid, jsonb) RENAME TO submit_capture_authorization_by_id;
  END IF;
END
$rename$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization_by_id(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization_by_id(uuid, jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.submit_capture_authorization(_link_id text, _payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  resolved_link_id uuid;
  normalized text := lower(trim(_link_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_link_id := normalized::uuid;
  ELSIF normalized ~ '^(aut-)?[0-9a-f]{8,10}$' THEN
    SELECT l.id INTO resolved_link_id
    FROM public.capture_authorization_links l
    WHERE (l.public_code = upper(trim(_link_id)) OR lower(replace(l.id::text, '-', '')) LIKE normalized || '%')
      AND l.status <> 'cancelled'
    LIMIT 1;
  ELSE
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;

  RETURN public.submit_capture_authorization_by_id(resolved_link_id, _payload);
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated'; END IF; END $g$;
