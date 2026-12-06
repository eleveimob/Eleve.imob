-- Compatibilidade robusta para links curtos gerados no frontend.
-- Quando o backend ainda retorna o UUID interno, a interface expõe somente
-- os primeiros 10 caracteres hexadecimais. O banco resolve esse prefixo.

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS public_code text;

CREATE UNIQUE INDEX IF NOT EXISTS capture_authorization_links_public_code_uidx
  ON public.capture_authorization_links(public_code)
  WHERE public_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(
  _id text
)
RETURNS TABLE (id uuid, status text, seller_name text, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  resolved_id uuid;
  normalized text := lower(trim(_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_id := normalized::uuid;
  ELSIF normalized ~ '^[0-9a-f]{8,10}$' THEN
    SELECT l.id INTO resolved_id
    FROM public.capture_authorization_links l
    WHERE (l.public_code = upper(trim(_id)) OR lower(replace(l.id::text, '-', '')) LIKE normalized || '%')
      AND l.status <> 'cancelled'
    LIMIT 1;
  ELSE
    RETURN;
  END IF;

  IF resolved_id IS NULL THEN RETURN; END IF;

  RETURN QUERY
  SELECT l.id, l.status, l.seller_name, l.expires_at
  FROM public.capture_authorization_links l
  WHERE l.id = resolved_id AND l.status <> 'cancelled';
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.submit_capture_authorization(
  _link_id text,
  _payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  normalized text := lower(trim(_link_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_link_id := normalized::uuid;
  ELSIF normalized ~ '^[0-9a-f]{8,10}$' THEN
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

  RETURN public.submit_capture_authorization(resolved_link_id, _payload);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated'; END IF; END $g$;

SELECT 'RESOLUÇÃO DE LINKS CURTOS INSTALADA COM SUCESSO' AS resultado;
