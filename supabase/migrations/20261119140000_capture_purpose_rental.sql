-- Captação de locação: finalidade (venda | locação | venda e locação) no link do proprietário, na submissão e na captação.
-- Aditivo e idempotente. Links e captações antigos continuam 'sale'. Uma captação ativa por imóvel E por finalidade
-- (venda e locação do mesmo imóvel podem coexistir; duas de locação ou duas de venda não). A captação de locação nasce
-- 'pending' e passa pelo mesmo fluxo de aprovação (property_captures_approval_guard não foi alterado).
-- A captação de locação guarda o aluguel em rent_value e property_value = 0: não infla valores captados de venda.

ALTER TABLE public.capture_authorization_links ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'sale';
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'sale';
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS rent_value numeric;
ALTER TABLE public.capture_authorization_submissions
  ADD COLUMN IF NOT EXISTS rent_value numeric,
  ADD COLUMN IF NOT EXISTS admin_fee_pct numeric,
  ADD COLUMN IF NOT EXISTS accepted_guarantees text[],
  ADD COLUMN IF NOT EXISTS furnished boolean,
  ADD COLUMN IF NOT EXISTS accepts_pets boolean,
  ADD COLUMN IF NOT EXISTS min_lease_months integer,
  ADD COLUMN IF NOT EXISTS available_from date,
  ADD COLUMN IF NOT EXISTS intermediation_pct numeric;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_authorization_links_kind_check') THEN
    ALTER TABLE public.capture_authorization_links ADD CONSTRAINT capture_authorization_links_kind_check CHECK (kind IN ('sale', 'rental', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'property_captures_purpose_check') THEN
    ALTER TABLE public.property_captures ADD CONSTRAINT property_captures_purpose_check CHECK (purpose IN ('sale', 'rental') AND (purpose = 'rental' OR rent_value IS NULL) AND (rent_value IS NULL OR (rent_value > 0 AND rent_value < 1e9)));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_submissions_rental_check') THEN
    ALTER TABLE public.capture_authorization_submissions ADD CONSTRAINT capture_submissions_rental_check CHECK (
      (rent_value IS NULL OR (rent_value > 0 AND rent_value < 1e9))
      AND (admin_fee_pct IS NULL OR admin_fee_pct BETWEEN 0 AND 100)
      AND (intermediation_pct IS NULL OR intermediation_pct BETWEEN 0 AND 100)
      AND (min_lease_months IS NULL OR min_lease_months BETWEEN 1 AND 120)
      AND (accepted_guarantees IS NULL OR accepted_guarantees <@ ARRAY['caucao', 'fiador', 'seguro_fianca', 'titulo_capitalizacao', 'sem_garantia']::text[]));
  END IF;
END $$;

-- Uma captação por link E finalidade (o índice antigo era só por link).
DROP INDEX IF EXISTS public.property_captures_authorization_link_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS property_captures_authorization_link_purpose_uidx
  ON public.property_captures (authorization_link_id, purpose) WHERE authorization_link_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS property_captures_key_purpose_active_idx
  ON public.property_captures (public.normalize_property_code(property_code), purpose) WHERE approval_status <> 'rejected';

-- Duplicidade por finalidade.
CREATE OR REPLACE FUNCTION public.block_duplicate_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  k text := public.normalize_property_code(NEW.property_code);
  me uuid := public.current_broker_id();
  c record; is_party boolean;
BEGIN
  IF k IS NULL OR NEW.approval_status = 'rejected' OR NEW.authorization_link_id IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND k IS NOT DISTINCT FROM public.normalize_property_code(OLD.property_code) AND OLD.purpose IS NOT DISTINCT FROM NEW.purpose AND OLD.approval_status <> 'rejected' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('capture:' || k || ':' || NEW.purpose, 0));
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.co_broker_ids, x.created_at, x.approval_status AS status, b.name INTO c
    FROM public.property_captures x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.approval_status <> 'rejected' AND x.id <> NEW.id AND x.purpose = NEW.purpose AND public.normalize_property_code(x.property_code) = k
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  is_party := me IS NOT NULL AND (me = c.broker_id OR me = c.fifty_broker_id OR me = ANY (coalesce(c.co_broker_ids, '{}')));
  RAISE EXCEPTION '%', public.duplicate_notice('capture', coalesce(c.name, 'outro corretor'), c.created_at, c.status, is_party)
    USING ERRCODE = 'VD002', HINT = 'CAPTURE_ALREADY_REGISTERED',
          DETAIL = jsonb_build_object('code', 'CAPTURE_ALREADY_REGISTERED', 'purpose', NEW.purpose, 'by', c.name, 'at', c.created_at, 'status', c.status, 'is_party', is_party, 'capture_id', CASE WHEN is_party THEN c.id END)::text;
END $function$;

DROP FUNCTION IF EXISTS public.check_capture_duplicate(text, uuid);
CREATE OR REPLACE FUNCTION public.check_capture_duplicate(_property_code text, _exclude_id uuid DEFAULT NULL::uuid, _purpose text DEFAULT 'sale')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  me uuid := public.current_broker_id();
  k text := public.normalize_property_code(_property_code);
  c record; is_party boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É necessário estar autenticado.'; END IF;
  IF _purpose NOT IN ('sale', 'rental') THEN RAISE EXCEPTION 'Finalidade inválida.'; END IF;
  IF k IS NULL THEN RETURN jsonb_build_object('exists', false); END IF;
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.co_broker_ids, x.created_at, x.approval_status AS status, b.name INTO c
    FROM public.property_captures x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.approval_status <> 'rejected' AND x.purpose = _purpose AND public.normalize_property_code(x.property_code) = k AND (_exclude_id IS NULL OR x.id <> _exclude_id)
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('exists', false); END IF;
  is_party := me IS NOT NULL AND (me = c.broker_id OR me = c.fifty_broker_id OR me = ANY (coalesce(c.co_broker_ids, '{}')));
  RETURN jsonb_build_object('exists', true, 'purpose', _purpose, 'is_party', is_party, 'by', c.name, 'at', c.created_at, 'status', c.status,
    'capture_id', CASE WHEN is_party THEN c.id END, 'message', public.duplicate_notice('capture', coalesce(c.name, 'outro corretor'), c.created_at, c.status, is_party));
END $function$;
DO $g$ BEGIN IF to_regprocedure('public.check_capture_duplicate(text, uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.check_capture_duplicate(text, uuid, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.check_capture_duplicate(text, uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.check_capture_duplicate(text, uuid, text) TO authenticated, service_role'; END IF; END $g$;

-- Link do proprietário com finalidade. Substitui a assinatura de 3 argumentos (sem sobrecarga ambígua: a de 2 continua para versões antigas do cliente).
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, uuid, uuid[]);
CREATE OR REPLACE FUNCTION public.create_capture_authorization_link(_seller_name text, _seller_broker_id uuid, _co_broker_ids uuid[] DEFAULT NULL::uuid[], _kind text DEFAULT 'sale')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  new_id uuid;
  resolved_broker_id uuid;
  resolved_seller_name text;
  new_public_code text;
  cleaned_co_broker_ids uuid[];
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente gestor autorizado pode criar links.'; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É necessário estar autenticado para gerar o link.'; END IF;
  IF coalesce(_kind, 'sale') NOT IN ('sale', 'rental', 'both') THEN RAISE EXCEPTION 'Finalidade da captação inválida.'; END IF;
  SELECT b.id, b.name INTO resolved_broker_id, resolved_seller_name FROM public.brokers b WHERE b.id = _seller_broker_id AND b.active = true;
  IF resolved_broker_id IS NULL THEN RAISE EXCEPTION 'Selecione um corretor responsável válido.'; END IF;
  SELECT array_agg(DISTINCT co.id) INTO cleaned_co_broker_ids
    FROM unnest(coalesce(_co_broker_ids, ARRAY[]::uuid[])) AS raw(id)
    JOIN public.brokers co ON co.id = raw.id AND co.active = true
   WHERE co.id <> resolved_broker_id;
  LOOP
    new_public_code := 'AUT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.capture_authorization_links l WHERE l.public_code = new_public_code);
  END LOOP;
  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, public_code, co_broker_ids, kind)
  VALUES (auth.uid(), resolved_broker_id, coalesce(nullif(trim(resolved_seller_name), ''), nullif(trim(_seller_name), ''), 'Corretor responsável'), new_public_code, cleaned_co_broker_ids, coalesce(_kind, 'sale'))
  RETURNING id INTO new_id;
  RETURN new_public_code;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid, uuid[], text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_capture_authorization_link(text, uuid, uuid[], text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_capture_authorization_link(text, uuid, uuid[], text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text, uuid, uuid[], text) TO authenticated, service_role'; END IF; END $g$;

-- A página pública precisa saber a finalidade para mostrar o formulário certo (e nada além do necessário).
DROP FUNCTION IF EXISTS public.get_public_capture_authorization_link(text);
CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(_id text)
RETURNS TABLE(id uuid, status text, seller_name text, expires_at timestamptz, kind text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  resolved_id uuid;
  normalized text := lower(trim(_id));
BEGIN
  IF normalized ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    resolved_id := normalized::uuid;
  ELSIF normalized ~ '^(aut-)?[0-9a-f]{8,10}$' THEN
    SELECT l.id INTO resolved_id FROM public.capture_authorization_links l
     WHERE (l.public_code = upper(trim(_id)) OR lower(replace(l.id::text, '-', '')) LIKE normalized || '%') AND l.status <> 'cancelled' LIMIT 1;
  ELSE
    RETURN;
  END IF;
  IF resolved_id IS NULL THEN RETURN; END IF;
  RETURN QUERY SELECT l.id, l.status, l.seller_name, l.expires_at, l.kind FROM public.capture_authorization_links l WHERE l.id = resolved_id AND l.status <> 'cancelled';
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_public_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon, authenticated, service_role'; END IF; END $g$;

-- Envio do proprietário: valida conforme a finalidade do link (a finalidade vem do link, nunca do payload).
CREATE OR REPLACE FUNCTION public.submit_capture_authorization_by_id(_link_id uuid, _payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  link_status text; link_expires timestamptz; link_kind text; new_submission_id uuid;
  signature_url text := _payload->>'signatureDataUrl';
  selfie_url text := _payload->>'selfieDataUrl';
  owner_property_value numeric := nullif(_payload->>'propertyValue', '')::numeric;
  rent numeric := nullif(_payload->>'rentValue', '')::numeric;
  guarantees text[];
BEGIN
  IF octet_length(_payload::text) > 8000000 THEN RAISE EXCEPTION 'Payload da autorização excede o limite seguro.'; END IF;
  SELECT status, expires_at, kind INTO link_status, link_expires, link_kind FROM public.capture_authorization_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Link de autorização não encontrado.'; END IF;
  IF link_status <> 'pending' THEN RAISE EXCEPTION 'Esta autorização já foi enviada anteriormente.'; END IF;
  IF link_expires < now() THEN RAISE EXCEPTION 'Este link expirou. Peça ao corretor para gerar um novo.'; END IF;
  IF link_kind IN ('sale', 'both') AND coalesce(owner_property_value, 0) <= 0 THEN RAISE EXCEPTION 'Informe o valor do imóvel.'; END IF;
  IF link_kind IN ('rental', 'both') AND (coalesce(rent, 0) <= 0 OR rent >= 1e9) THEN RAISE EXCEPTION 'Informe o valor do aluguel pretendido.'; END IF;
  IF link_kind = 'rental' THEN owner_property_value := 0; END IF;
  IF link_kind = 'sale' THEN rent := NULL; END IF;
  IF coalesce(trim(signature_url), '') = '' THEN RAISE EXCEPTION 'Assinatura obrigatória.'; END IF;
  IF coalesce(trim(selfie_url), '') = '' THEN RAISE EXCEPTION 'Selfie obrigatória.'; END IF;
  IF link_kind <> 'sale' AND jsonb_typeof(_payload->'acceptedGuarantees') = 'array' THEN
    SELECT coalesce(array_agg(g), ARRAY[]::text[]) INTO guarantees FROM jsonb_array_elements_text(_payload->'acceptedGuarantees') g WHERE g IN ('caucao', 'fiador', 'seguro_fianca', 'titulo_capitalizacao', 'sem_garantia');
  END IF;

  INSERT INTO public.capture_authorization_submissions (
    link_id, property_value, property_street, property_number, property_complement, property_neighborhood,
    property_city, property_state, property_zip, condominium_value, iptu_value, iptu_code,
    registry_number, averbado, accepts_financing, owner_name, owner_rg, owner_cpf, owner_phone,
    owner_email, owner_street, owner_number, owner_complement, owner_neighborhood, owner_city,
    owner_state, owner_zip, exclusive, exclusivity_days, signature_data_url, selfie_data_url,
    rent_value, admin_fee_pct, accepted_guarantees, furnished, accepts_pets, min_lease_months, available_from, intermediation_pct
  ) VALUES (
    _link_id, owner_property_value, _payload->>'propertyStreet', _payload->>'propertyNumber',
    nullif(trim(coalesce(_payload->>'propertyComplement', '')), ''), _payload->>'propertyNeighborhood',
    _payload->>'propertyCity', upper(_payload->>'propertyState'), _payload->>'propertyZip',
    nullif(_payload->>'condominiumValue', '')::numeric, coalesce(nullif(_payload->>'iptuValue', '')::numeric, 0), _payload->>'iptuCode',
    _payload->>'registryNumber', coalesce((_payload->>'averbado')::boolean, false), coalesce((_payload->>'acceptsFinancing')::boolean, false),
    _payload->>'ownerName', _payload->>'ownerRg', _payload->>'ownerCpf', _payload->>'ownerPhone', _payload->>'ownerEmail',
    _payload->>'ownerStreet', _payload->>'ownerNumber', nullif(trim(coalesce(_payload->>'ownerComplement', '')), ''),
    _payload->>'ownerNeighborhood', _payload->>'ownerCity', upper(_payload->>'ownerState'), _payload->>'ownerZip',
    coalesce((_payload->>'exclusive')::boolean, false), nullif(_payload->>'exclusivityDays', '')::integer, signature_url, selfie_url,
    rent,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE nullif(_payload->>'adminFeePct', '')::numeric END,
    guarantees,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE (_payload->>'furnished')::boolean END,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE (_payload->>'acceptsPets')::boolean END,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE nullif(_payload->>'minLeaseMonths', '')::integer END,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE nullif(_payload->>'availableFrom', '')::date END,
    CASE WHEN link_kind = 'sale' THEN NULL ELSE nullif(_payload->>'intermediationPct', '')::numeric END
  ) RETURNING id INTO new_submission_id;

  UPDATE public.capture_authorization_links SET status = 'submitted', submitted_at = now() WHERE id = _link_id;
  RETURN new_submission_id;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization_by_id(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.submit_capture_authorization_by_id(uuid, jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_capture_authorization_by_id(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.submit_capture_authorization_by_id(uuid, jsonb) TO service_role'; END IF; END $g$;

-- Ao assinar: cria a captação de venda e/ou de locação (cada uma pendente, no mesmo fluxo de aprovação).
CREATE OR REPLACE FUNCTION public.sync_signed_capture_authorization_to_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  submission public.capture_authorization_submissions%ROWTYPE;
  generated_property_code text;
  at_date date;
BEGIN
  IF NEW.status <> 'submitted' OR NEW.seller_broker_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO submission FROM public.capture_authorization_submissions WHERE link_id = NEW.id LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  generated_property_code := coalesce(nullif(trim(NEW.assigned_property_code), ''),
    'CAP-' || to_char(coalesce(NEW.submitted_at, submission.submitted_at, now()), 'YYYY') || '-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 8)));
  at_date := coalesce(NEW.submitted_at, submission.submitted_at, now())::date;

  IF NEW.kind IN ('sale', 'both') AND coalesce(submission.property_value, 0) > 0 THEN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict, purpose)
    VALUES (NEW.seller_broker_id, generated_property_code, submission.property_value, at_date,
            'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.', NEW.owner_id, NEW.id, coalesce(NEW.owner_conflict, false), 'sale')
    ON CONFLICT DO NOTHING;
  END IF;
  IF NEW.kind IN ('rental', 'both') AND coalesce(submission.rent_value, 0) > 0 THEN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, rent_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict, purpose)
    VALUES (NEW.seller_broker_id, generated_property_code, 0, submission.rent_value, at_date,
            'Captação de locação registrada pela autorização preenchida e assinada pelo proprietário.', NEW.owner_id, NEW.id, coalesce(NEW.owner_conflict, false), 'rental')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

-- Atribuição do código do imóvel: vale para as captações do link (venda e/ou locação) e confere duplicidade por finalidade.
CREATE OR REPLACE FUNCTION public.assign_capture_authorization_property_code(_link_id text, _property_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  resolved_link_id uuid; link_creator_id uuid; link_status text; responsible_broker_id uuid; link_seller_name text;
  link_submitted_at timestamptz; link_owner_id uuid; link_owner_conflict boolean; link_kind text;
  submitted_property_value numeric; submitted_rent numeric;
  normalized_code text := upper(trim(_property_code));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É necessário estar autenticado para atribuir o código do imóvel.'; END IF;
  IF normalized_code IS NULL OR length(normalized_code) < 2 OR length(normalized_code) > 60 THEN RAISE EXCEPTION 'Informe um código entre 2 e 60 caracteres.'; END IF;
  SELECT l.id, l.created_by, l.status, l.seller_broker_id, l.seller_name, l.submitted_at, l.owner_id, l.owner_conflict, l.kind
    INTO resolved_link_id, link_creator_id, link_status, responsible_broker_id, link_seller_name, link_submitted_at, link_owner_id, link_owner_conflict, link_kind
    FROM public.capture_authorization_links l
   WHERE l.id::text = trim(_link_id) OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
   LIMIT 1 FOR UPDATE;
  IF resolved_link_id IS NULL THEN RAISE EXCEPTION 'Autorização não encontrada.'; END IF;
  IF NOT (public.is_admin() OR link_creator_id = auth.uid() OR responsible_broker_id = public.current_broker_id()) THEN
    RAISE EXCEPTION 'Você não tem permissão para atribuir código a esta autorização.';
  END IF;
  IF link_status <> 'submitted' THEN RAISE EXCEPTION 'O código só pode ser atribuído após a autorização ser assinada.'; END IF;

  responsible_broker_id := coalesce(responsible_broker_id, public.resolve_capture_authorization_broker_id(link_creator_id, link_seller_name));
  SELECT s.property_value, s.rent_value INTO submitted_property_value, submitted_rent FROM public.capture_authorization_submissions s WHERE s.link_id = resolved_link_id;
  IF responsible_broker_id IS NULL THEN RAISE EXCEPTION 'Não foi possível identificar o corretor responsável por esta autorização. Atualize o corretor no cadastro do link.'; END IF;
  IF link_kind IN ('sale', 'both') AND coalesce(submitted_property_value, 0) <= 0 THEN RAISE EXCEPTION 'Esta autorização não possui um valor de imóvel válido.'; END IF;
  IF link_kind IN ('rental', 'both') AND coalesce(submitted_rent, 0) <= 0 THEN RAISE EXCEPTION 'Esta autorização não possui um valor de aluguel válido.'; END IF;

  -- Código em uso por OUTRO imóvel na mesma finalidade (venda e locação do mesmo imóvel convivem).
  IF EXISTS (
    SELECT 1 FROM public.property_captures c
     WHERE upper(c.property_code) = normalized_code AND c.approval_status <> 'rejected'
       AND c.authorization_link_id IS DISTINCT FROM resolved_link_id
       AND ((c.purpose = 'sale' AND link_kind IN ('sale', 'both')) OR (c.purpose = 'rental' AND link_kind IN ('rental', 'both')))
  ) THEN RAISE EXCEPTION 'Este código já está sendo utilizado por outro imóvel.'; END IF;

  UPDATE public.capture_authorization_links SET assigned_property_code = normalized_code, seller_broker_id = responsible_broker_id WHERE id = resolved_link_id;
  UPDATE public.property_captures SET property_code = normalized_code WHERE authorization_link_id = resolved_link_id;

  IF link_kind IN ('sale', 'both') AND NOT EXISTS (SELECT 1 FROM public.property_captures WHERE authorization_link_id = resolved_link_id AND purpose = 'sale') THEN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict, purpose)
    VALUES (responsible_broker_id, normalized_code, submitted_property_value, coalesce(link_submitted_at, now())::date,
            'Registrado pela autorização preenchida pelo proprietário.', link_owner_id, resolved_link_id, coalesce(link_owner_conflict, false), 'sale');
  END IF;
  IF link_kind IN ('rental', 'both') AND NOT EXISTS (SELECT 1 FROM public.property_captures WHERE authorization_link_id = resolved_link_id AND purpose = 'rental') THEN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, rent_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict, purpose)
    VALUES (responsible_broker_id, normalized_code, 0, submitted_rent, coalesce(link_submitted_at, now())::date,
            'Captação de locação registrada pela autorização preenchida pelo proprietário.', link_owner_id, resolved_link_id, coalesce(link_owner_conflict, false), 'rental');
  END IF;
  RETURN normalized_code;
END;
$function$;
