-- Cancelamento de links pendentes de autorização.
-- Aceita tanto UUIDs antigos quanto códigos públicos como AUT-7F9B2D4C8E.

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS public_code text;

DROP FUNCTION IF EXISTS public.cancel_capture_authorization_link(uuid);
DROP FUNCTION IF EXISTS public.cancel_capture_authorization_link(text);

CREATE FUNCTION public.cancel_capture_authorization_link(_link_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  link_creator_id uuid;
  link_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para cancelar a autorização.';
  END IF;

  SELECT l.id, l.created_by, l.status
  INTO resolved_link_id, link_creator_id, link_status
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (public.is_admin() OR link_creator_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você não tem permissão para cancelar esta autorização.';
  END IF;

  IF link_status <> 'pending' THEN
    RAISE EXCEPTION 'Somente autorizações pendentes podem ser canceladas.';
  END IF;

  UPDATE public.capture_authorization_links
  SET status = 'cancelled'
  WHERE id = resolved_link_id;

  RETURN true;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.cancel_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.cancel_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.cancel_capture_authorization_link(text) TO authenticated'; END IF; END $g$;

SELECT 'CANCELAMENTO DE AUTORIZAÇÕES CORRIGIDO COM SUCESSO' AS resultado;
