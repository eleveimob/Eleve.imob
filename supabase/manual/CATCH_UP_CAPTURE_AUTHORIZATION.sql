-- ELEVE - CATCH-UP: autorizações de captação
-- Este arquivo concatena, na ordem correta, todas as migrations do recurso
-- de "Autorização de comercialização" que ainda não haviam sido executadas
-- no banco (é por isso que "cancel_capture_authorization_link" não era
-- encontrado). Execute TODO este arquivo de uma vez no SQL Editor.
-- Idempotente: seguro para executar novamente.

-- =========================================================
-- 20260912153000_short_capture_authorization_links.sql
-- =========================================================

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS public_code text;

UPDATE public.capture_authorization_links
SET public_code = upper(substr(md5(id::text), 1, 8))
WHERE public_code IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS capture_authorization_links_public_code_uidx
  ON public.capture_authorization_links(public_code);

-- =========================================================
-- 20260912170000_cancel_capture_authorization.sql
-- =========================================================

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.capture_authorization_links'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%pending%submitted%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.capture_authorization_links DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE public.capture_authorization_links
  DROP CONSTRAINT IF EXISTS capture_authorization_links_status_check;

ALTER TABLE public.capture_authorization_links
  ADD CONSTRAINT capture_authorization_links_status_check
  CHECK (status IN ('pending', 'submitted', 'cancelled'));

-- =========================================================
-- 20260912190000_capture_owner_registry_and_conflicts.sql
-- =========================================================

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

REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text, uuid) TO authenticated;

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

REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated;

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

REVOKE ALL ON FUNCTION public.submit_capture_authorization(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text, jsonb) TO anon, authenticated;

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

REVOKE ALL ON FUNCTION public.get_capture_authorization_conflicts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_capture_authorization_conflicts(uuid) TO authenticated;

-- =========================================================
-- 20260912200000_short_public_authorization_codes.sql
-- (create_capture_authorization_link recreated identically; safe no-op)
-- =========================================================

-- =========================================================
-- 20260912210000_fix_cancel_capture_authorization.sql
-- =========================================================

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

REVOKE ALL ON FUNCTION public.cancel_capture_authorization_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_capture_authorization_link(text) TO authenticated;

-- =========================================================
-- 20260912220000_assign_capture_property_code.sql
-- =========================================================

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS assigned_property_code text;

DROP FUNCTION IF EXISTS public.assign_capture_authorization_property_code(text, text);

CREATE FUNCTION public.assign_capture_authorization_property_code(
  _link_id text,
  _property_code text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  link_creator_id uuid;
  link_status text;
  responsible_broker_id uuid;
  link_submitted_at timestamptz;
  submitted_property_value numeric;
  normalized_code text := upper(trim(_property_code));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para atribuir o código do imóvel.';
  END IF;

  IF normalized_code IS NULL OR length(normalized_code) < 2 OR length(normalized_code) > 60 THEN
    RAISE EXCEPTION 'Informe um código entre 2 e 60 caracteres.';
  END IF;

  SELECT l.id, l.created_by, l.status, l.seller_broker_id, l.submitted_at
  INTO resolved_link_id, link_creator_id, link_status, responsible_broker_id, link_submitted_at
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (public.is_admin() OR link_creator_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você não tem permissão para atribuir código a esta autorização.';
  END IF;

  IF link_status <> 'submitted' THEN
    RAISE EXCEPTION 'O código só pode ser atribuído após a autorização ser assinada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.property_captures c
    WHERE upper(c.property_code) = normalized_code
      AND c.authorization_link_id IS DISTINCT FROM resolved_link_id
  ) THEN
    RAISE EXCEPTION 'Este código já está sendo utilizado por outro imóvel.';
  END IF;

  UPDATE public.capture_authorization_links
  SET assigned_property_code = normalized_code
  WHERE id = resolved_link_id;

  UPDATE public.property_captures
  SET property_code = normalized_code
  WHERE authorization_link_id = resolved_link_id;

  IF NOT FOUND THEN
    SELECT s.property_value
    INTO submitted_property_value
    FROM public.capture_authorization_submissions s
    WHERE s.link_id = resolved_link_id;

    IF responsible_broker_id IS NULL OR submitted_property_value IS NULL THEN
      RAISE EXCEPTION 'Não foi possível criar a captação: faltam dados do corretor ou do imóvel.';
    END IF;

    INSERT INTO public.property_captures (
      broker_id, property_code, property_value, captured_at, notes, authorization_link_id
    ) VALUES (
      responsible_broker_id,
      normalized_code,
      submitted_property_value,
      coalesce(link_submitted_at, now())::date,
      'Registrado pela autorização preenchida pelo proprietário.',
      resolved_link_id
    );
  END IF;

  RETURN normalized_code;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_capture_authorization_property_code(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_capture_authorization_property_code(text, text) TO authenticated;

-- =========================================================
-- 20260912230000_capture_authorization_uploads.sql
-- =========================================================

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_file_path text,
  ADD COLUMN IF NOT EXISTS authorization_file_name text,
  ADD COLUMN IF NOT EXISTS authorization_file_mime_type text,
  ADD COLUMN IF NOT EXISTS authorization_file_size bigint;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('capture-authorizations', 'capture-authorizations', false, 20971520, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 20971520,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

DROP POLICY IF EXISTS "capture authorizations manager select" ON storage.objects;
CREATE POLICY "capture authorizations manager select" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager insert" ON storage.objects;
CREATE POLICY "capture authorizations manager insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager update" ON storage.objects;
CREATE POLICY "capture authorizations manager update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin())
WITH CHECK (bucket_id = 'capture-authorizations' AND public.is_admin());

DROP POLICY IF EXISTS "capture authorizations manager delete" ON storage.objects;
CREATE POLICY "capture authorizations manager delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.is_admin());

-- =========================================================
-- 20260912240000_sync_signed_authorizations_to_captures.sql
-- (superseded by the 250000 version below, included for the trigger wiring)
-- =========================================================

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_link_id uuid REFERENCES public.capture_authorization_links(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS property_captures_authorization_link_uidx
  ON public.property_captures(authorization_link_id)
  WHERE authorization_link_id IS NOT NULL;

-- =========================================================
-- 20260912250000_recover_missing_capture_broker.sql
-- =========================================================

CREATE OR REPLACE FUNCTION public.resolve_capture_authorization_broker_id(
  _created_by uuid,
  _seller_name text
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_broker_id uuid;
BEGIN
  SELECT p.broker_id
  INTO resolved_broker_id
  FROM public.profiles p
  JOIN public.brokers b ON b.id = p.broker_id AND b.active = true
  WHERE p.id = _created_by
  LIMIT 1;

  IF resolved_broker_id IS NOT NULL THEN
    RETURN resolved_broker_id;
  END IF;

  SELECT b.id
  INTO resolved_broker_id
  FROM public.brokers b
  WHERE b.active = true
    AND lower(trim(b.name)) = lower(trim(coalesce(_seller_name, '')))
  ORDER BY b.created_at
  LIMIT 1;

  RETURN resolved_broker_id;
END;
$$;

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
    broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict
  ) VALUES (
    resolved_broker_id, generated_property_code, submission.property_value,
    coalesce(NEW.submitted_at, submission.submitted_at, now())::date,
    'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.',
    NEW.owner_id, NEW.id, coalesce(NEW.owner_conflict, false)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_signed_capture_authorization_to_capture ON public.capture_authorization_links;
CREATE TRIGGER sync_signed_capture_authorization_to_capture
AFTER INSERT OR UPDATE OF status, submitted_at
ON public.capture_authorization_links
FOR EACH ROW
EXECUTE FUNCTION public.sync_signed_capture_authorization_to_capture();

CREATE OR REPLACE FUNCTION public.assign_capture_authorization_property_code(
  _link_id text,
  _property_code text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  link_creator_id uuid;
  link_status text;
  responsible_broker_id uuid;
  link_seller_name text;
  link_submitted_at timestamptz;
  link_owner_id uuid;
  link_owner_conflict boolean;
  submitted_property_value numeric;
  normalized_code text := upper(trim(_property_code));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para atribuir o código do imóvel.';
  END IF;

  IF normalized_code IS NULL OR length(normalized_code) < 2 OR length(normalized_code) > 60 THEN
    RAISE EXCEPTION 'Informe um código entre 2 e 60 caracteres.';
  END IF;

  SELECT
    l.id, l.created_by, l.status, l.seller_broker_id, l.seller_name, l.submitted_at, l.owner_id, l.owner_conflict
  INTO
    resolved_link_id, link_creator_id, link_status, responsible_broker_id, link_seller_name, link_submitted_at, link_owner_id, link_owner_conflict
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (public.is_admin() OR link_creator_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você não tem permissão para atribuir código a esta autorização.';
  END IF;

  IF link_status <> 'submitted' THEN
    RAISE EXCEPTION 'O código só pode ser atribuído após a autorização ser assinada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.property_captures c
    WHERE upper(c.property_code) = normalized_code
      AND c.authorization_link_id IS DISTINCT FROM resolved_link_id
  ) THEN
    RAISE EXCEPTION 'Este código já está sendo utilizado por outro imóvel.';
  END IF;

  responsible_broker_id := coalesce(
    responsible_broker_id,
    public.resolve_capture_authorization_broker_id(link_creator_id, link_seller_name)
  );

  SELECT s.property_value
  INTO submitted_property_value
  FROM public.capture_authorization_submissions s
  WHERE s.link_id = resolved_link_id;

  IF responsible_broker_id IS NULL THEN
    RAISE EXCEPTION 'Não foi possível identificar o corretor responsável por esta autorização. Atualize o corretor no cadastro do link.';
  END IF;

  IF coalesce(submitted_property_value, 0) <= 0 THEN
    RAISE EXCEPTION 'Esta autorização não possui um valor de imóvel válido.';
  END IF;

  UPDATE public.capture_authorization_links
  SET assigned_property_code = normalized_code, seller_broker_id = responsible_broker_id
  WHERE id = resolved_link_id;

  UPDATE public.property_captures
  SET property_code = normalized_code
  WHERE authorization_link_id = resolved_link_id;

  IF NOT FOUND THEN
    INSERT INTO public.property_captures (
      broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict
    ) VALUES (
      responsible_broker_id, normalized_code, submitted_property_value,
      coalesce(link_submitted_at, now())::date,
      'Registrado pela autorização preenchida pelo proprietário.',
      link_owner_id, resolved_link_id, coalesce(link_owner_conflict, false)
    );
  END IF;

  RETURN normalized_code;
END;
$$;

INSERT INTO public.property_captures (
  broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict
)
SELECT
  resolved.broker_id,
  coalesce(
    nullif(trim(link.assigned_property_code), ''),
    'CAP-' || to_char(coalesce(link.submitted_at, submission.submitted_at, now()), 'YYYY') || '-' || upper(substr(replace(link.id::text, '-', ''), 1, 8))
  ),
  submission.property_value,
  coalesce(link.submitted_at, submission.submitted_at, now())::date,
  'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.',
  link.owner_id,
  link.id,
  coalesce(link.owner_conflict, false)
FROM public.capture_authorization_links AS link
JOIN public.capture_authorization_submissions AS submission ON submission.link_id = link.id
CROSS JOIN LATERAL (
  SELECT coalesce(link.seller_broker_id, public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name)) AS broker_id
) AS resolved
WHERE link.status = 'submitted'
  AND resolved.broker_id IS NOT NULL
  AND coalesce(submission.property_value, 0) > 0
  AND NOT EXISTS (SELECT 1 FROM public.property_captures AS capture WHERE capture.authorization_link_id = link.id);

UPDATE public.capture_authorization_links AS link
SET seller_broker_id = public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name)
WHERE link.seller_broker_id IS NULL
  AND public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name) IS NOT NULL;

REVOKE ALL ON FUNCTION public.resolve_capture_authorization_broker_id(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_signed_capture_authorization_to_capture() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_capture_authorization_property_code(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_capture_authorization_property_code(text, text) TO authenticated;

-- =========================================================
-- 20260912260000_broker_authorization_signatures.sql
-- =========================================================

ALTER TABLE public.brokers
  ADD COLUMN IF NOT EXISTS authorization_signature_path text,
  ADD COLUMN IF NOT EXISTS authorization_signature_updated_at timestamptz;

CREATE OR REPLACE FUNCTION public.save_broker_authorization_signature_path(
  _broker_id uuid,
  _path text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.';
  END IF;

  IF _broker_id IS NULL
     OR _path IS DISTINCT FROM (_broker_id::text || '/authorization-signature.png') THEN
    RAISE EXCEPTION 'Caminho de assinatura inválido.';
  END IF;

  IF NOT public.is_admin()
     AND public.current_broker_id() IS DISTINCT FROM _broker_id THEN
    RAISE EXCEPTION 'Você só pode salvar a sua própria assinatura.';
  END IF;

  UPDATE public.brokers
  SET authorization_signature_path = _path,
      authorization_signature_updated_at = now()
  WHERE id = _broker_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.save_broker_authorization_signature_path(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_broker_authorization_signature_path(uuid, text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('broker-authorization-signatures', 'broker-authorization-signatures', false, 2097152, ARRAY['image/png']::text[])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png']::text[];

DROP POLICY IF EXISTS "broker authorization signatures select" ON storage.objects;
CREATE POLICY "broker authorization signatures select" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures insert" ON storage.objects;
CREATE POLICY "broker authorization signatures insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures update" ON storage.objects;
CREATE POLICY "broker authorization signatures update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text))
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures delete" ON storage.objects;
CREATE POLICY "broker authorization signatures delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

SELECT 'CATCH-UP DE AUTORIZAÇÕES DE CAPTAÇÃO CONCLUÍDO COM SUCESSO' AS resultado;
