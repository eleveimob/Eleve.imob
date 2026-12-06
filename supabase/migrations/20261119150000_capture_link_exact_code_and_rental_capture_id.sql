-- Red team do link público de captação: a busca por prefixo do id (8 a 10 hex) permitia tentar adivinhar links.
-- Agora só valem o UUID completo ou o código público completo (AUT- + 10 hex). Links existentes têm public_code.
-- Também: rentals.capture_id liga a locação à captação de origem (aditivo).
CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(_id text)
RETURNS TABLE(id uuid, status text, seller_name text, expires_at timestamptz, kind text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  resolved_id uuid;
  normalized text := lower(trim(_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_id := normalized::uuid;
  ELSIF normalized ~ '^aut-[0-9a-f]{10}$' THEN
    SELECT l.id INTO resolved_id FROM public.capture_authorization_links l WHERE l.public_code = upper(normalized) AND l.status <> 'cancelled' LIMIT 1;
  ELSE
    RETURN;
  END IF;
  IF resolved_id IS NULL THEN RETURN; END IF;
  RETURN QUERY SELECT l.id, l.status, l.seller_name, l.expires_at, l.kind FROM public.capture_authorization_links l WHERE l.id = resolved_id AND l.status <> 'cancelled';
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated, service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.submit_capture_authorization(_link_id text, _payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  resolved_link_id uuid;
  normalized text := lower(trim(_link_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_link_id := normalized::uuid;
  ELSIF normalized ~ '^aut-[0-9a-f]{10}$' THEN
    SELECT l.id INTO resolved_link_id FROM public.capture_authorization_links l WHERE l.public_code = upper(normalized) AND l.status <> 'cancelled' LIMIT 1;
  ELSE
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;
  IF resolved_link_id IS NULL THEN RAISE EXCEPTION 'Link de autorização não encontrado.'; END IF;
  RETURN public.submit_capture_authorization_by_id(resolved_link_id, _payload);
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated, service_role'; END IF; END $g$;

ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS capture_id uuid REFERENCES public.property_captures(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rentals_capture_id_idx ON public.rentals (capture_id) WHERE capture_id IS NOT NULL;
