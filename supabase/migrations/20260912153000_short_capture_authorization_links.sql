-- Links públicos curtos para a autorização do proprietário.
-- Mantém o UUID interno como chave primária, mas passa a expor um código
-- curto e legível na URL: /autorizacao/AB12CD34.
-- Também mantém compatibilidade com os links antigos baseados em UUID.

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS public_code text;

-- Preenche os links já existentes antes de criar o índice único.
UPDATE public.capture_authorization_links
SET public_code = upper(substr(md5(id::text), 1, 8))
WHERE public_code IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS capture_authorization_links_public_code_uidx
  ON public.capture_authorization_links(public_code);

-- A função já era usada pelo frontend com apenas _seller_name.
-- O retorno agora é o código curto, que o frontend já coloca diretamente
-- na URL /autorizacao/{retorno}.
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text);

CREATE FUNCTION public.create_capture_authorization_link(
  _seller_name text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  new_code text;
  resolved_broker_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para gerar o link.';
  END IF;

  SELECT broker_id INTO resolved_broker_id
  FROM public.profiles
  WHERE id = auth.uid();

  LOOP
    new_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.capture_authorization_links
      WHERE public_code = new_code
    );
  END LOOP;

  INSERT INTO public.capture_authorization_links (
    created_by,
    seller_broker_id,
    seller_name,
    public_code
  )
  VALUES (
    auth.uid(),
    resolved_broker_id,
    coalesce(nullif(trim(_seller_name), ''), 'Vendedor / corretor responsável'),
    new_code
  )
  RETURNING id INTO new_id;

  RETURN new_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text) TO authenticated'; END IF; END $g$;

-- Nova sobrecarga pública aceita o código curto. O parâmetro continua se
-- chamando _id para não exigir nenhuma mudança no frontend atual.
-- Se receber um UUID antigo, também resolve normalmente.
CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(
  _id text
)
RETURNS TABLE (
  id uuid,
  status text,
  seller_name text,
  expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.status, l.seller_name, l.expires_at
  FROM public.capture_authorization_links l
  WHERE l.public_code = upper(trim(_id))
     OR l.id::text = trim(_id);
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated'; END IF; END $g$;

-- O formulário público continua enviando para a função UUID internamente.
-- Esta sobrecarga permite que o frontend atual envie o código curto diretamente
-- e o banco resolva o UUID sem alterar o restante do fluxo.
CREATE OR REPLACE FUNCTION public.submit_capture_authorization(
  _link_id text,
  _payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
BEGIN
  SELECT l.id
  INTO resolved_link_id
  FROM public.capture_authorization_links l
  WHERE l.public_code = upper(trim(_link_id))
     OR l.id::text = trim(_link_id)
  LIMIT 1;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;

  RETURN public.submit_capture_authorization(resolved_link_id, _payload);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated'; END IF; END $g$;

SELECT 'LINKS CURTOS DE AUTORIZAÇÃO INSTALADOS COM SUCESSO' AS resultado;
