-- The broker no longer sets the property value when generating the link —
-- the owner defines it themselves inside the public authorization form.
-- Moves property_value from capture_authorization_links (set at link
-- creation) to capture_authorization_submissions (set at submission).

ALTER TABLE public.capture_authorization_links DROP COLUMN IF EXISTS property_value;

ALTER TABLE public.capture_authorization_submissions
  ADD COLUMN IF NOT EXISTS property_value numeric(14,2);

UPDATE public.capture_authorization_submissions
SET property_value = 0
WHERE property_value IS NULL;

ALTER TABLE public.capture_authorization_submissions
  ALTER COLUMN property_value SET NOT NULL;

ALTER TABLE public.capture_authorization_submissions
  DROP CONSTRAINT IF EXISTS capture_authorization_submissions_property_value_check;

ALTER TABLE public.capture_authorization_submissions
  ADD CONSTRAINT capture_authorization_submissions_property_value_check CHECK (property_value > 0);

-- Signature changes (drops the _property_value argument), so the old
-- two-argument overload must be dropped explicitly.
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, numeric);

CREATE OR REPLACE FUNCTION public.create_capture_authorization_link(
  _seller_name text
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

  SELECT broker_id INTO resolved_broker_id
  FROM public.profiles
  WHERE id = auth.uid();

  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name)
  VALUES (
    auth.uid(),
    resolved_broker_id,
    coalesce(nullif(trim(_seller_name), ''), 'Vendedor / corretor responsável')
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text) TO authenticated'; END IF; END $g$;

-- Return shape changes (drops property_value), so this must be dropped
-- explicitly before being recreated — CREATE OR REPLACE cannot change a
-- function's RETURNS TABLE column list.
DROP FUNCTION IF EXISTS public.get_public_capture_authorization_link(uuid);

CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(
  _id uuid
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
  WHERE l.id = _id;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(uuid) TO anon, authenticated'; END IF; END $g$;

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
  owner_property_value numeric := (_payload->>'propertyValue')::numeric;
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

  IF coalesce(owner_property_value, 0) <= 0 THEN
    RAISE EXCEPTION 'Informe o valor do imóvel.';
  END IF;

  IF coalesce(trim(signature_url), '') = '' THEN
    RAISE EXCEPTION 'Assinatura obrigatória.';
  END IF;

  IF coalesce(trim(selfie_url), '') = '' THEN
    RAISE EXCEPTION 'Selfie obrigatória.';
  END IF;

  INSERT INTO public.capture_authorization_submissions (
    link_id, property_value, property_street, property_number, property_complement, property_neighborhood,
    property_city, property_state, property_zip, condominium_value, iptu_value, iptu_code,
    registry_number, averbado, accepts_financing, owner_name, owner_rg, owner_cpf, owner_phone,
    owner_email, owner_street, owner_number, owner_complement, owner_neighborhood, owner_city,
    owner_state, owner_zip, exclusive, exclusivity_days, signature_data_url, selfie_data_url
  ) VALUES (
    _link_id,
    owner_property_value,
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

SELECT 'CAPTURE AUTHORIZATION: VALOR DO IMOVEL AGORA E DEFINIDO PELO PROPRIETARIO' AS resultado;
