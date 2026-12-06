-- Registra proprietários que enviam a autorização e identifica captações
-- realizadas por corretores diferentes para o mesmo CPF.

CREATE TABLE IF NOT EXISTS public.capture_owners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cpf_normalized text NOT NULL UNIQUE CHECK (cpf_normalized ~ '^[0-9]{11}$'),
  full_name text NOT NULL,
  rg text,
  phone text,
  email text,
  address_street text,
  address_number text,
  address_complement text,
  address_neighborhood text,
  address_city text,
  address_state text,
  address_zip text,
  first_registered_at timestamptz NOT NULL DEFAULT now(),
  last_registered_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.capture_owners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.capture_owners FROM PUBLIC;
REVOKE ALL ON public.capture_owners FROM anon;
REVOKE ALL ON public.capture_owners FROM authenticated;
GRANT ALL ON public.capture_owners TO service_role;

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.capture_owners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_conflict boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS public_code text;

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.capture_owners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS authorization_link_id uuid REFERENCES public.capture_authorization_links(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_conflict boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS property_captures_authorization_link_uidx
  ON public.property_captures(authorization_link_id)
  WHERE authorization_link_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS property_captures_owner_idx
  ON public.property_captures(owner_id, captured_at DESC)
  WHERE owner_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS capture_authorization_links_owner_idx
  ON public.capture_authorization_links(owner_id, submitted_at DESC)
  WHERE owner_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS capture_authorization_links_public_code_uidx
  ON public.capture_authorization_links(public_code)
  WHERE public_code IS NOT NULL;

-- Registra as autorizações já preenchidas, para que o alerta também considere
-- o histórico que existia antes deste fluxo.
INSERT INTO public.capture_owners (
  cpf_normalized, full_name, rg, phone, email,
  address_street, address_number, address_complement, address_neighborhood,
  address_city, address_state, address_zip, first_registered_at, last_registered_at
)
SELECT DISTINCT ON (regexp_replace(s.owner_cpf, '\D', '', 'g'))
  regexp_replace(s.owner_cpf, '\D', '', 'g'),
  s.owner_name, s.owner_rg, s.owner_phone, s.owner_email,
  s.owner_street, s.owner_number, s.owner_complement, s.owner_neighborhood,
  s.owner_city, s.owner_state, s.owner_zip, s.submitted_at, s.submitted_at
FROM public.capture_authorization_submissions s
WHERE regexp_replace(s.owner_cpf, '\D', '', 'g') ~ '^[0-9]{11}$'
ORDER BY regexp_replace(s.owner_cpf, '\D', '', 'g'), s.submitted_at DESC
ON CONFLICT (cpf_normalized) DO UPDATE SET
  full_name = EXCLUDED.full_name,
  rg = EXCLUDED.rg,
  phone = EXCLUDED.phone,
  email = EXCLUDED.email,
  address_street = EXCLUDED.address_street,
  address_number = EXCLUDED.address_number,
  address_complement = EXCLUDED.address_complement,
  address_neighborhood = EXCLUDED.address_neighborhood,
  address_city = EXCLUDED.address_city,
  address_state = EXCLUDED.address_state,
  address_zip = EXCLUDED.address_zip,
  last_registered_at = GREATEST(public.capture_owners.last_registered_at, EXCLUDED.last_registered_at);

UPDATE public.capture_authorization_links l
SET owner_id = o.id
FROM public.capture_authorization_submissions s
JOIN public.capture_owners o ON o.cpf_normalized = regexp_replace(s.owner_cpf, '\D', '', 'g')
WHERE s.link_id = l.id
  AND l.owner_id IS NULL;

INSERT INTO public.property_captures (
  broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id
)
SELECT
  l.seller_broker_id,
  'CAP-' || to_char(coalesce(l.submitted_at, s.submitted_at), 'YYYY') || '-' || upper(substr(replace(l.id::text, '-', ''), 1, 8)),
  s.property_value,
  coalesce(l.submitted_at, s.submitted_at)::date,
  'Registrado pela autorização preenchida pelo proprietário.',
  l.owner_id,
  l.id
FROM public.capture_authorization_links l
JOIN public.capture_authorization_submissions s ON s.link_id = l.id
WHERE l.status = 'submitted'
  AND l.seller_broker_id IS NOT NULL
ON CONFLICT (authorization_link_id) WHERE authorization_link_id IS NOT NULL DO NOTHING;

UPDATE public.capture_authorization_links l
SET owner_conflict = EXISTS (
  SELECT 1
  FROM public.property_captures c
  WHERE c.owner_id = l.owner_id
    AND c.authorization_link_id IS DISTINCT FROM l.id
    AND c.broker_id <> l.seller_broker_id
)
WHERE l.owner_id IS NOT NULL;

UPDATE public.property_captures c
SET owner_conflict = l.owner_conflict
FROM public.capture_authorization_links l
WHERE l.id = c.authorization_link_id;

-- Substitui as variações antigas por uma única API pública, que aceita UUID
-- completo ou código público quando este estiver disponível.
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, numeric);
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text);
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, uuid);

CREATE FUNCTION public.create_capture_authorization_link(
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

  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, public_code)
  VALUES (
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

DROP FUNCTION IF EXISTS public.get_public_capture_authorization_link(uuid);
DROP FUNCTION IF EXISTS public.get_public_capture_authorization_link(text);

CREATE FUNCTION public.get_public_capture_authorization_link(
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
  WHERE l.id::text = trim(_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_id)));
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated'; END IF; END $g$;

DROP FUNCTION IF EXISTS public.submit_capture_authorization(uuid, jsonb);
DROP FUNCTION IF EXISTS public.submit_capture_authorization(text, jsonb);

CREATE FUNCTION public.submit_capture_authorization(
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
  link_status text;
  link_expires timestamptz;
  responsible_broker_id uuid;
  new_submission_id uuid;
  resolved_owner_id uuid;
  owner_property_value numeric := nullif(_payload->>'propertyValue', '')::numeric;
  owner_cpf_normalized text := regexp_replace(coalesce(_payload->>'ownerCpf', ''), '\D', '', 'g');
  signature_url text := _payload->>'signatureDataUrl';
  selfie_url text := _payload->>'selfieDataUrl';
  has_conflict boolean := false;
  generated_property_code text;
BEGIN
  SELECT l.id, l.status, l.expires_at, l.seller_broker_id
  INTO resolved_link_id, link_status, link_expires, responsible_broker_id
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Link de autorização não encontrado.';
  END IF;

  IF link_status <> 'pending' THEN
    RAISE EXCEPTION 'Esta autorização já foi enviada anteriormente.';
  END IF;

  IF link_expires < now() THEN
    RAISE EXCEPTION 'Este link expirou. Peça ao corretor para gerar um novo.';
  END IF;

  IF responsible_broker_id IS NULL THEN
    RAISE EXCEPTION 'Este link não possui corretor responsável.';
  END IF;

  IF coalesce(owner_property_value, 0) <= 0 THEN
    RAISE EXCEPTION 'Informe o valor do imóvel.';
  END IF;

  IF owner_cpf_normalized !~ '^[0-9]{11}$' THEN
    RAISE EXCEPTION 'Informe um CPF válido.';
  END IF;

  IF coalesce(trim(signature_url), '') = '' THEN
    RAISE EXCEPTION 'Assinatura obrigatória.';
  END IF;

  IF coalesce(trim(selfie_url), '') = '' THEN
    RAISE EXCEPTION 'Selfie obrigatória.';
  END IF;

  INSERT INTO public.capture_owners (
    cpf_normalized, full_name, rg, phone, email,
    address_street, address_number, address_complement, address_neighborhood,
    address_city, address_state, address_zip, last_registered_at
  ) VALUES (
    owner_cpf_normalized, trim(_payload->>'ownerName'), trim(_payload->>'ownerRg'), trim(_payload->>'ownerPhone'), trim(_payload->>'ownerEmail'),
    trim(_payload->>'ownerStreet'), trim(_payload->>'ownerNumber'), nullif(trim(coalesce(_payload->>'ownerComplement', '')), ''), trim(_payload->>'ownerNeighborhood'),
    trim(_payload->>'ownerCity'), upper(trim(_payload->>'ownerState')), trim(_payload->>'ownerZip'), now()
  )
  ON CONFLICT (cpf_normalized) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    rg = EXCLUDED.rg,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    address_street = EXCLUDED.address_street,
    address_number = EXCLUDED.address_number,
    address_complement = EXCLUDED.address_complement,
    address_neighborhood = EXCLUDED.address_neighborhood,
    address_city = EXCLUDED.address_city,
    address_state = EXCLUDED.address_state,
    address_zip = EXCLUDED.address_zip,
    last_registered_at = now()
  RETURNING id INTO resolved_owner_id;

  SELECT EXISTS (
    SELECT 1
    FROM public.property_captures c
    WHERE c.owner_id = resolved_owner_id
      AND c.broker_id <> responsible_broker_id
  ) INTO has_conflict;

  INSERT INTO public.capture_authorization_submissions (
    link_id, property_value, property_street, property_number, property_complement, property_neighborhood,
    property_city, property_state, property_zip, condominium_value, iptu_value, iptu_code,
    registry_number, averbado, accepts_financing, owner_name, owner_rg, owner_cpf, owner_phone,
    owner_email, owner_street, owner_number, owner_complement, owner_neighborhood, owner_city,
    owner_state, owner_zip, exclusive, exclusivity_days, signature_data_url, selfie_data_url
  ) VALUES (
    resolved_link_id, owner_property_value,
    trim(_payload->>'propertyStreet'), trim(_payload->>'propertyNumber'), nullif(trim(coalesce(_payload->>'propertyComplement', '')), ''), trim(_payload->>'propertyNeighborhood'),
    trim(_payload->>'propertyCity'), upper(trim(_payload->>'propertyState')), trim(_payload->>'propertyZip'), nullif(_payload->>'condominiumValue', '')::numeric, (_payload->>'iptuValue')::numeric, trim(_payload->>'iptuCode'),
    trim(_payload->>'registryNumber'), coalesce((_payload->>'averbado')::boolean, false), coalesce((_payload->>'acceptsFinancing')::boolean, false), trim(_payload->>'ownerName'), trim(_payload->>'ownerRg'), trim(_payload->>'ownerCpf'), trim(_payload->>'ownerPhone'),
    trim(_payload->>'ownerEmail'), trim(_payload->>'ownerStreet'), trim(_payload->>'ownerNumber'), nullif(trim(coalesce(_payload->>'ownerComplement', '')), ''), trim(_payload->>'ownerNeighborhood'), trim(_payload->>'ownerCity'),
    upper(trim(_payload->>'ownerState')), trim(_payload->>'ownerZip'), coalesce((_payload->>'exclusive')::boolean, false), nullif(_payload->>'exclusivityDays', '')::integer, signature_url, selfie_url
  )
  RETURNING id INTO new_submission_id;

  generated_property_code := 'CAP-' || to_char(current_date, 'YYYY') || '-' || upper(substr(replace(new_submission_id::text, '-', ''), 1, 8));

  INSERT INTO public.property_captures (
    broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict
  ) VALUES (
    responsible_broker_id, generated_property_code, owner_property_value, current_date,
    'Registrado pela autorização preenchida pelo proprietário.', resolved_owner_id, resolved_link_id, has_conflict
  );

  UPDATE public.capture_authorization_links
  SET status = 'submitted', submitted_at = now(), owner_id = resolved_owner_id, owner_conflict = has_conflict
  WHERE id = resolved_link_id;

  RETURN new_submission_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization(text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.get_capture_authorization_conflicts(
  _link_id uuid
)
RETURNS TABLE (
  broker_id uuid,
  broker_name text,
  property_codes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link_owner_id uuid;
  responsible_broker_id uuid;
BEGIN
  SELECT l.owner_id, l.seller_broker_id
  INTO link_owner_id, responsible_broker_id
  FROM public.capture_authorization_links l
  WHERE l.id = _link_id
    AND (public.is_admin() OR l.created_by = auth.uid());

  IF link_owner_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT c.broker_id, b.name, array_agg(DISTINCT c.property_code ORDER BY c.property_code)
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  WHERE c.owner_id = link_owner_id
    AND c.authorization_link_id IS DISTINCT FROM _link_id
    AND c.broker_id <> responsible_broker_id
  GROUP BY c.broker_id, b.name
  ORDER BY b.name;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_capture_authorization_conflicts(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_capture_authorization_conflicts(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_capture_authorization_conflicts(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_capture_authorization_conflicts(uuid) TO authenticated'; END IF; END $g$;

SELECT 'REGISTRO DE PROPRIETÁRIOS E ALERTA DE CONFLITO DE CAPTAÇÃO INSTALADOS COM SUCESSO' AS resultado;
