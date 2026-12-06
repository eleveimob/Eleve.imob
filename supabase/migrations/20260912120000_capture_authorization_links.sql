-- ELEVE: link publico de autorizacao de comercializacao para o proprietario
-- preencher, assinar e enviar selfie, sem precisar de login. Gera a mesma
-- autorizacao (PDF) que o corretor ja preenche manualmente, agora preenchida
-- pelo proprio proprietario, com assinatura e selfie na segunda pagina.
-- Seguro para executar mais de uma vez.

-- =========================================================
-- 1. LINKS GERADOS PELO CORRETOR/GESTOR
-- =========================================================

CREATE TABLE IF NOT EXISTS public.capture_authorization_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  seller_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  seller_name text NOT NULL,
  property_value numeric(14,2) NOT NULL CHECK (property_value > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  submitted_at timestamptz
);

CREATE INDEX IF NOT EXISTS capture_authorization_links_created_by_idx
  ON public.capture_authorization_links(created_by);

ALTER TABLE public.capture_authorization_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.capture_authorization_links FROM PUBLIC;
REVOKE ALL ON public.capture_authorization_links FROM anon;
REVOKE ALL ON public.capture_authorization_links FROM authenticated;
GRANT SELECT ON public.capture_authorization_links TO authenticated;
GRANT ALL ON public.capture_authorization_links TO service_role;

DROP POLICY IF EXISTS "capture authorization links strict read"
ON public.capture_authorization_links;

CREATE POLICY "capture authorization links strict read"
ON public.capture_authorization_links
FOR SELECT
TO authenticated
USING (public.is_admin() OR created_by = auth.uid());

-- =========================================================
-- 2. DADOS ENVIADOS PELO PROPRIETARIO
-- =========================================================

CREATE TABLE IF NOT EXISTS public.capture_authorization_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL UNIQUE REFERENCES public.capture_authorization_links(id) ON DELETE CASCADE,

  property_street text NOT NULL,
  property_number text NOT NULL,
  property_complement text,
  property_neighborhood text NOT NULL,
  property_city text NOT NULL,
  property_state text NOT NULL,
  property_zip text NOT NULL,
  condominium_value numeric(14,2),
  iptu_value numeric(14,2) NOT NULL,
  iptu_code text NOT NULL,
  registry_number text NOT NULL,
  averbado boolean NOT NULL DEFAULT false,
  accepts_financing boolean NOT NULL DEFAULT false,

  owner_name text NOT NULL,
  owner_rg text NOT NULL,
  owner_cpf text NOT NULL,
  owner_phone text NOT NULL,
  owner_email text NOT NULL,
  owner_street text NOT NULL,
  owner_number text NOT NULL,
  owner_complement text,
  owner_neighborhood text NOT NULL,
  owner_city text NOT NULL,
  owner_state text NOT NULL,
  owner_zip text NOT NULL,

  exclusive boolean NOT NULL DEFAULT false,
  exclusivity_days integer,

  signature_data_url text NOT NULL,
  selfie_data_url text NOT NULL,

  submitted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.capture_authorization_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.capture_authorization_submissions FROM PUBLIC;
REVOKE ALL ON public.capture_authorization_submissions FROM anon;
REVOKE ALL ON public.capture_authorization_submissions FROM authenticated;
GRANT SELECT ON public.capture_authorization_submissions TO authenticated;
GRANT ALL ON public.capture_authorization_submissions TO service_role;

DROP POLICY IF EXISTS "capture authorization submissions strict read"
ON public.capture_authorization_submissions;

CREATE POLICY "capture authorization submissions strict read"
ON public.capture_authorization_submissions
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.capture_authorization_links l
    WHERE l.id = capture_authorization_submissions.link_id
      AND (public.is_admin() OR l.created_by = auth.uid())
  )
);

-- =========================================================
-- 3. GERAR O LINK (CORRETOR/GESTOR AUTENTICADO)
-- =========================================================

CREATE OR REPLACE FUNCTION public.create_capture_authorization_link(
  _seller_name text,
  _property_value numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  resolved_broker_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para gerar o link.';
  END IF;

  IF coalesce(_property_value, 0) <= 0 THEN
    RAISE EXCEPTION 'Informe o valor do imóvel.';
  END IF;

  SELECT broker_id INTO resolved_broker_id
  FROM public.profiles
  WHERE id = auth.uid();

  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, property_value)
  VALUES (
    auth.uid(),
    resolved_broker_id,
    coalesce(nullif(trim(_seller_name), ''), 'Vendedor / corretor responsável'),
    _property_value
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, numeric)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text, numeric) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, numeric)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text, numeric) TO authenticated'; END IF; END $g$;

-- =========================================================
-- 4. LEITURA PUBLICA MINIMA DO LINK (SEM LOGIN)
--
-- Retorna somente o essencial para a pagina publica renderizar o
-- formulario ou a mensagem de link invalido/expirado/ja enviado.
-- Nunca expõe created_by nem qualquer outro dado do corretor.
-- =========================================================

CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(
  _id uuid
)
RETURNS TABLE (
  id uuid,
  status text,
  seller_name text,
  property_value numeric,
  expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.status, l.seller_name, l.property_value, l.expires_at
  FROM public.capture_authorization_links l
  WHERE l.id = _id;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(uuid) TO anon, authenticated'; END IF; END $g$;

-- =========================================================
-- 5. ENVIO DO FORMULARIO PELO PROPRIETARIO (SEM LOGIN)
--
-- Um unico parametro jsonb evita erros de posicao de argumento com
-- tantos campos. Bloqueia reenvio (link ja 'submitted') e link expirado.
-- =========================================================

CREATE OR REPLACE FUNCTION public.submit_capture_authorization(
  _link_id uuid,
  _payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link_status text;
  link_expires timestamptz;
  new_submission_id uuid;
  signature_url text := _payload->>'signatureDataUrl';
  selfie_url text := _payload->>'selfieDataUrl';
BEGIN
  SELECT status, expires_at INTO link_status, link_expires
  FROM public.capture_authorization_links
  WHERE id = _link_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;

  IF link_status <> 'pending' THEN
    RAISE EXCEPTION 'Esta autorização já foi enviada anteriormente.';
  END IF;

  IF link_expires < now() THEN
    RAISE EXCEPTION 'Este link expirou. Peça ao corretor para gerar um novo.';
  END IF;

  IF coalesce(trim(signature_url), '') = '' THEN
    RAISE EXCEPTION 'Assinatura obrigatória.';
  END IF;

  IF coalesce(trim(selfie_url), '') = '' THEN
    RAISE EXCEPTION 'Selfie obrigatória.';
  END IF;

  INSERT INTO public.capture_authorization_submissions (
    link_id, property_street, property_number, property_complement, property_neighborhood,
    property_city, property_state, property_zip, condominium_value, iptu_value, iptu_code,
    registry_number, averbado, accepts_financing, owner_name, owner_rg, owner_cpf, owner_phone,
    owner_email, owner_street, owner_number, owner_complement, owner_neighborhood, owner_city,
    owner_state, owner_zip, exclusive, exclusivity_days, signature_data_url, selfie_data_url
  ) VALUES (
    _link_id,
    _payload->>'propertyStreet',
    _payload->>'propertyNumber',
    nullif(trim(coalesce(_payload->>'propertyComplement', '')), ''),
    _payload->>'propertyNeighborhood',
    _payload->>'propertyCity',
    upper(_payload->>'propertyState'),
    _payload->>'propertyZip',
    nullif(_payload->>'condominiumValue', '')::numeric,
    (_payload->>'iptuValue')::numeric,
    _payload->>'iptuCode',
    _payload->>'registryNumber',
    coalesce((_payload->>'averbado')::boolean, false),
    coalesce((_payload->>'acceptsFinancing')::boolean, false),
    _payload->>'ownerName',
    _payload->>'ownerRg',
    _payload->>'ownerCpf',
    _payload->>'ownerPhone',
    _payload->>'ownerEmail',
    _payload->>'ownerStreet',
    _payload->>'ownerNumber',
    nullif(trim(coalesce(_payload->>'ownerComplement', '')), ''),
    _payload->>'ownerNeighborhood',
    _payload->>'ownerCity',
    upper(_payload->>'ownerState'),
    _payload->>'ownerZip',
    coalesce((_payload->>'exclusive')::boolean, false),
    nullif(_payload->>'exclusivityDays', '')::integer,
    signature_url,
    selfie_url
  )
  RETURNING id INTO new_submission_id;

  UPDATE public.capture_authorization_links
  SET status = 'submitted', submitted_at = now()
  WHERE id = _link_id;

  RETURN new_submission_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(uuid, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(uuid, jsonb) TO anon, authenticated'; END IF; END $g$;

SELECT 'LINK DE AUTORIZACAO DE COMERCIALIZACAO INSTALADO COM SUCESSO' AS resultado;
