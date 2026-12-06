-- Ficha de proposta por link: o corretor escolhe o gerente; antes era preenchido pela equipe automaticamente.
DROP FUNCTION IF EXISTS public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean);

CREATE OR REPLACE FUNCTION public.create_proposal_link(
  _kind text, _property_code text, _property_address text, _asking_value numeric,
  _proponent_name text, _proponent_phone text, _proponent_cpf text,
  _co_broker_ids uuid[] DEFAULT NULL, _lead_id uuid DEFAULT NULL, _valid_days integer DEFAULT 15, _broker_id uuid DEFAULT NULL,
  _proponent_email text DEFAULT NULL, _deliver boolean DEFAULT false, _manager_broker_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  admin boolean := coalesce(public.is_admin(), false);
  broker uuid;
  cpf text := nullif(public.esign_digits(_proponent_cpf), '');
  days integer := greatest(1, least(coalesce(_valid_days, 15), 60));
  link_id uuid := gen_random_uuid();
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  code text := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
                      + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
  co uuid[];
  managers uuid[];
  expires timestamptz := now() + make_interval(days => days);
  mail text := nullif(lower(btrim(coalesce(_proponent_email, ''))), '');
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND approved IS TRUE AND access_status = 'approved') THEN RAISE EXCEPTION 'Conta não aprovada.' USING ERRCODE = '42501'; END IF;
  IF NOT (admin OR public.has_page_access('proposals', true)) THEN RAISE EXCEPTION 'Você não pode enviar links de proposta.' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('purchase', 'rental') THEN RAISE EXCEPTION 'Tipo de proposta inválido.'; END IF;
  IF cpf IS NOT NULL AND NOT public.esign_valid_cpf(cpf) THEN RAISE EXCEPTION 'O CPF informado não é válido.'; END IF;
  IF mail IS NOT NULL AND mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Informe um e-mail válido para o cliente.'; END IF;
  IF _deliver AND mail IS NULL AND char_length(public.esign_digits(coalesce(_proponent_phone, ''))) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe o WhatsApp (com DDD) ou o e-mail do cliente.'; END IF;

  broker := public.eleve_approved_broker_id();
  IF admin AND _broker_id IS NOT NULL THEN broker := _broker_id; END IF;
  IF broker IS NULL THEN RAISE EXCEPTION 'Seu usuário precisa estar vinculado a um corretor para enviar propostas.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brokers b WHERE b.id = broker AND b.active) THEN RAISE EXCEPTION 'Corretor responsável inválido.'; END IF;

  SELECT coalesce(array_agg(DISTINCT x.id), '{}') INTO co
    FROM unnest(coalesce(_co_broker_ids, '{}')) AS x(id) JOIN public.brokers b ON b.id = x.id AND b.active WHERE x.id <> broker;
  -- O gerente é o que o corretor escolher (só gerentes e gestores cadastrados); nada é preenchido sozinho.
  IF _manager_broker_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.verified_manager_directory() d WHERE d.id = _manager_broker_id) THEN
    RAISE EXCEPTION 'Escolha um gerente cadastrado.';
  END IF;
  managers := CASE WHEN _manager_broker_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[_manager_broker_id] END;

  IF _lead_id IS NOT NULL AND NOT (admin OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = _lead_id AND l.owner_broker_id = broker)) THEN
    RAISE EXCEPTION 'Este lead não é seu.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.proposal_links (id, token_hash, code_hash, kind, created_by, broker_id, co_broker_ids, manager_broker_ids, lead_id, property_code, property_address, asking_value,
                                    proponent_name, proponent_phone, proponent_cpf, expires_at, proponent_email, code_private)
  VALUES (link_id, public.esign_sha256(token), CASE WHEN _deliver THEN public.esign_sha256('x' || encode(extensions.gen_random_bytes(16), 'hex')) ELSE public.esign_sha256(code || ':' || link_id::text) END, _kind, me, broker, co, managers, _lead_id,
          nullif(left(btrim(coalesce(_property_code, '')), 40), ''), nullif(left(btrim(coalesce(_property_address, '')), 300), ''),
          CASE WHEN _asking_value > 0 AND _asking_value < 1e11 THEN _asking_value END,
          left(btrim(coalesce(_proponent_name, '')), 160), nullif(left(btrim(coalesce(_proponent_phone, '')), 30), ''), cpf, expires, left(mail, 160), coalesce(_deliver, false));
  PERFORM public.proposal_link_log(link_id, 'created', NULL, NULL, jsonb_build_object('by', me, 'kind', _kind, 'cpf_required', cpf IS NOT NULL));
  RETURN jsonb_build_object('id', link_id, 'token', token, 'code', CASE WHEN _deliver THEN NULL ELSE code END, 'expires_at', expires);
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean, uuid) TO authenticated'; END IF; END $g$;
