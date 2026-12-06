-- 1) Deixa o corretor (ou gestor) criar a assinatura privada pelo celular,
--    em vez de precisar desenhá-la com o mouse no computador.
-- 2) Deixa marcar a captação como Fifty/Trifty ao gerar o link, selecionando
--    um ou mais corretores que também recebem crédito por ela.

CREATE TABLE IF NOT EXISTS public.broker_signature_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  short_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 minutes'),
  submitted_at timestamptz
);

DROP INDEX IF EXISTS broker_signature_links_short_code_idx;
CREATE UNIQUE INDEX broker_signature_links_short_code_idx ON public.broker_signature_links (short_code);
CREATE INDEX IF NOT EXISTS broker_signature_links_broker_idx ON public.broker_signature_links (broker_id);

ALTER TABLE public.broker_signature_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broker_signature_links FROM PUBLIC;
REVOKE ALL ON public.broker_signature_links FROM anon;
REVOKE ALL ON public.broker_signature_links FROM authenticated;
GRANT ALL ON public.broker_signature_links TO service_role;

DROP POLICY IF EXISTS "broker signature links strict read" ON public.broker_signature_links;
CREATE POLICY "broker signature links strict read"
ON public.broker_signature_links
FOR SELECT
TO authenticated
USING (public.is_admin() OR created_by = auth.uid());

-- Só quem já pode salvar a assinatura deste corretor (ele mesmo ou o gestor)
-- pode gerar um link para criá-la.
CREATE OR REPLACE FUNCTION public.create_broker_signature_link(_broker_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_code text;
  attempt int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para gerar o link.';
  END IF;

  IF NOT (public.is_admin() OR public.current_broker_id() IS NOT DISTINCT FROM _broker_id) THEN
    RAISE EXCEPTION 'Você só pode gerar um link de assinatura para si mesmo.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _broker_id) THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  LOOP
    attempt := attempt + 1;
    new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    BEGIN
      INSERT INTO public.broker_signature_links (broker_id, created_by, short_code)
      VALUES (_broker_id, auth.uid(), new_code);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF attempt >= 10 THEN
        RAISE EXCEPTION 'Não foi possível gerar um código único para o link. Tente novamente.';
      END IF;
    END;
  END LOOP;

  RETURN new_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_broker_signature_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_broker_signature_link(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_broker_signature_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_broker_signature_link(uuid) TO authenticated'; END IF; END $g$;

-- Leitura pública mínima: o celular precisa saber para qual pasta de corretor
-- enviar o arquivo, mas nada além disso é exposto.
CREATE OR REPLACE FUNCTION public.get_public_broker_signature_link(_code text)
RETURNS TABLE (status text, broker_id uuid, broker_name text, expires_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.status, l.broker_id, b.name, l.expires_at
  FROM public.broker_signature_links l
  JOIN public.brokers b ON b.id = l.broker_id
  WHERE l.short_code = upper(trim(_code));
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_broker_signature_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_broker_signature_link(text) TO anon, authenticated'; END IF; END $g$;

-- O celular envia o PNG diretamente para o Storage (ver policies abaixo) e
-- então chama esta função para confirmar o upload e vincular a assinatura.
CREATE OR REPLACE FUNCTION public.submit_broker_signature_link(_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_broker_id uuid;
  link_status text;
  link_expires timestamptz;
  expected_path text;
BEGIN
  SELECT broker_id, status, expires_at
  INTO resolved_broker_id, link_status, link_expires
  FROM public.broker_signature_links
  WHERE short_code = upper(trim(_code))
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

  expected_path := resolved_broker_id::text || '/authorization-signature.png';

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
  WHERE short_code = upper(trim(_code));
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.submit_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_broker_signature_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_broker_signature_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_broker_signature_link(text) TO anon, authenticated'; END IF; END $g$;

-- Permite que o celular (sem login) envie o PNG diretamente para a pasta do
-- corretor, mas só enquanto existir um link pendente e não expirado para
-- aquele corretor especificamente.
DROP POLICY IF EXISTS "broker authorization signatures anon pending insert" ON storage.objects;
CREATE POLICY "broker authorization signatures anon pending insert"
ON storage.objects FOR INSERT TO anon
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND EXISTS (
    SELECT 1 FROM public.broker_signature_links l
    WHERE l.status = 'pending'
      AND l.expires_at > now()
      AND name = l.broker_id::text || '/authorization-signature.png'
  )
);

DROP POLICY IF EXISTS "broker authorization signatures anon pending update" ON storage.objects;
CREATE POLICY "broker authorization signatures anon pending update"
ON storage.objects FOR UPDATE TO anon
USING (
  bucket_id = 'broker-authorization-signatures'
  AND EXISTS (
    SELECT 1 FROM public.broker_signature_links l
    WHERE l.status = 'pending'
      AND l.expires_at > now()
      AND name = l.broker_id::text || '/authorization-signature.png'
  )
)
WITH CHECK (
  bucket_id = 'broker-authorization-signatures'
  AND EXISTS (
    SELECT 1 FROM public.broker_signature_links l
    WHERE l.status = 'pending'
      AND l.expires_at > now()
      AND name = l.broker_id::text || '/authorization-signature.png'
  )
);

-- =========================================================
-- Fifty / Trifty: um ou mais corretores adicionais na captação.
-- =========================================================

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS co_broker_ids uuid[];

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS co_broker_ids uuid[];

DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, uuid);

CREATE FUNCTION public.create_capture_authorization_link(
  _seller_name text,
  _seller_broker_id uuid,
  _co_broker_ids uuid[] DEFAULT NULL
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
  cleaned_co_broker_ids uuid[];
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

  -- Remove o próprio corretor responsável e duplicados da lista de sócios.
  SELECT array_agg(DISTINCT co.id)
  INTO cleaned_co_broker_ids
  FROM unnest(coalesce(_co_broker_ids, ARRAY[]::uuid[])) AS raw(id)
  JOIN public.brokers co ON co.id = raw.id AND co.active = true
  WHERE co.id <> resolved_broker_id;

  LOOP
    new_public_code := 'AUT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.capture_authorization_links l WHERE l.public_code = new_public_code
    );
  END LOOP;

  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, public_code, co_broker_ids)
  VALUES (
    auth.uid(),
    resolved_broker_id,
    coalesce(nullif(trim(resolved_seller_name), ''), nullif(trim(_seller_name), ''), 'Corretor responsável'),
    new_public_code,
    cleaned_co_broker_ids
  )
  RETURNING id INTO new_id;

  RETURN new_public_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid, uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text, uuid, uuid[]) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid, uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text, uuid, uuid[]) TO authenticated'; END IF; END $g$;

-- Propaga os sócios da captação (fifty = 1 sócio; com 2+ sócios, o sistema de
-- ranking hoje só modela um sócio adicional, então o primeiro é usado como
-- fifty_broker_id e a lista completa fica preservada em co_broker_ids).
CREATE OR REPLACE FUNCTION public.sync_signed_capture_authorization_to_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  submission public.capture_authorization_submissions%ROWTYPE;
  generated_property_code text;
  resolved_broker_id uuid;
BEGIN
  IF NEW.status <> 'submitted' THEN
    RETURN NEW;
  END IF;

  resolved_broker_id := coalesce(
    NEW.seller_broker_id,
    public.resolve_capture_authorization_broker_id(NEW.created_by, NEW.seller_name)
  );

  IF resolved_broker_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO submission
  FROM public.capture_authorization_submissions
  WHERE link_id = NEW.id
  LIMIT 1;

  IF NOT FOUND OR coalesce(submission.property_value, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  generated_property_code := coalesce(
    nullif(trim(NEW.assigned_property_code), ''),
    'CAP-' || to_char(coalesce(NEW.submitted_at, submission.submitted_at, now()), 'YYYY') || '-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 8))
  );

  UPDATE public.capture_authorization_links
  SET seller_broker_id = resolved_broker_id
  WHERE id = NEW.id
    AND seller_broker_id IS NULL;

  INSERT INTO public.property_captures (
    broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict,
    is_fifty, fifty_broker_id, co_broker_ids
  ) VALUES (
    resolved_broker_id, generated_property_code, submission.property_value,
    coalesce(NEW.submitted_at, submission.submitted_at, now())::date,
    'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.',
    NEW.owner_id, NEW.id, coalesce(NEW.owner_conflict, false),
    coalesce(array_length(NEW.co_broker_ids, 1), 0) > 0,
    NEW.co_broker_ids[1],
    NEW.co_broker_ids
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

SELECT 'ASSINATURA POR CELULAR E FIFTY/TRIFTY EM AUTORIZAÇÕES INSTALADOS COM SUCESSO' AS resultado;
