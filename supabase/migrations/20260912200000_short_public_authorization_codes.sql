-- URLs curtas e contextualizadas para autorizações de captação.
-- Exemplo gerado: https://seu-dominio.com/autorizacao/AUT-7F9B2D4C8E

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS public_code text;

CREATE UNIQUE INDEX IF NOT EXISTS capture_authorization_links_public_code_uidx
  ON public.capture_authorization_links(public_code)
  WHERE public_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_capture_authorization_link(
  _seller_name text,
  _seller_broker_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  resolved_broker_id uuid;
  resolved_seller_name text;
  new_public_code text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para gerar o link.';
  END IF;

  SELECT b.id, b.name
  INTO resolved_broker_id, resolved_seller_name
  FROM public.brokers b
  WHERE b.id = _seller_broker_id
    AND b.active = true;

  IF resolved_broker_id IS NULL THEN
    RAISE EXCEPTION 'Selecione um corretor responsável válido.';
  END IF;

  LOOP
    new_public_code := 'AUT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.capture_authorization_links l
      WHERE l.public_code = new_public_code
    );
  END LOOP;

  INSERT INTO public.capture_authorization_links (
    created_by, seller_broker_id, seller_name, public_code
  ) VALUES (
    auth.uid(),
    resolved_broker_id,
    coalesce(nullif(trim(resolved_seller_name), ''), nullif(trim(_seller_name), ''), 'Corretor responsável'),
    new_public_code
  )
  RETURNING id INTO new_id;

  RETURN new_public_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text, uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text, uuid) TO authenticated'; END IF; END $g$;

SELECT 'CÓDIGOS CURTOS DE AUTORIZAÇÃO INSTALADOS COM SUCESSO' AS resultado;
