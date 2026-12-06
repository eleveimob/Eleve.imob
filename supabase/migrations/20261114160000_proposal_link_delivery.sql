-- Link de proposta: o corretor cadastra o WhatsApp e o e-mail do cliente ANTES do envio e o SISTEMA entrega o link e o código de acesso (WhatsApp API e Resend),
-- em mensagens separadas. O corretor não conhece o código ("code_private"); o cliente não recebe nenhum código no meio da assinatura.
-- Assinatura "avançada" = código entregue pelo sistema ao contato cadastrado. Sem canal configurado, o corretor segue enviando à mão e o nível é simples.
ALTER TABLE public.proposal_links ADD COLUMN IF NOT EXISTS proponent_email text;
ALTER TABLE public.proposal_links ADD COLUMN IF NOT EXISTS code_private boolean NOT NULL DEFAULT false;
ALTER TABLE public.proposal_links ADD COLUMN IF NOT EXISTS code_delivery jsonb NOT NULL DEFAULT '{}'::jsonb;

DROP FUNCTION IF EXISTS public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid);
DROP FUNCTION IF EXISTS public.reissue_proposal_link(uuid, integer);

CREATE OR REPLACE FUNCTION public.create_proposal_link(
  _kind text, _property_code text, _property_address text, _asking_value numeric,
  _proponent_name text, _proponent_phone text, _proponent_cpf text,
  _co_broker_ids uuid[] DEFAULT NULL, _lead_id uuid DEFAULT NULL, _valid_days integer DEFAULT 15, _broker_id uuid DEFAULT NULL,
  _proponent_email text DEFAULT NULL, _deliver boolean DEFAULT false)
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
  SELECT coalesce(array_agg(DISTINCT m), '{}') INTO managers FROM (
    SELECT t.manager_broker_id AS m FROM public.management_team_members mm JOIN public.management_teams t ON t.id = mm.team_id AND t.active WHERE mm.broker_id = broker AND t.manager_broker_id IS NOT NULL
    UNION SELECT t.sub_manager_broker_id FROM public.management_team_members mm JOIN public.management_teams t ON t.id = mm.team_id AND t.active WHERE mm.broker_id = broker AND t.sub_manager_broker_id IS NOT NULL) s;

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
DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid, text, boolean) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.reissue_proposal_link(_link_id uuid, _valid_days integer DEFAULT NULL, _deliver boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  l public.proposal_links;
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  code text := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
                      + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
  expires timestamptz;
  private boolean;
BEGIN
  SELECT * INTO l FROM public.proposal_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND OR NOT public.proposal_link_can_manage(l) THEN RAISE EXCEPTION 'Link não encontrado.' USING ERRCODE = '42501'; END IF;
  IF l.status IN ('submitted', 'cancelled') THEN RAISE EXCEPTION 'Este link já foi % e não pode ser reenviado.', CASE l.status WHEN 'submitted' THEN 'preenchido' ELSE 'cancelado' END; END IF;
  private := l.code_private OR coalesce(_deliver, false);
  expires := CASE WHEN _valid_days IS NULL THEN greatest(l.expires_at, now() + interval '1 day') ELSE now() + make_interval(days => greatest(1, least(_valid_days, 60))) END;
  UPDATE public.proposal_links SET token_hash = public.esign_sha256(token), code_hash = CASE WHEN private THEN public.esign_sha256('x' || encode(extensions.gen_random_bytes(16), 'hex')) ELSE public.esign_sha256(code || ':' || l.id::text) END,
         code_private = private, code_delivery = '{}'::jsonb, failed_attempts = 0, locked_until = NULL, expires_at = expires, status = 'pending' WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'reissued', NULL, NULL, jsonb_build_object('by', (SELECT auth.uid())));
  RETURN jsonb_build_object('id', l.id, 'token', token, 'code', CASE WHEN private THEN NULL ELSE code END, 'expires_at', expires);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.reissue_proposal_link(uuid, integer, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.reissue_proposal_link(uuid, integer, boolean) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.reissue_proposal_link(uuid, integer, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.reissue_proposal_link(uuid, integer, boolean) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.proposal_link_unlock(_token text, _cpf text, _code text, _ip text, _agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; broker_first text; manager_name text; sub public.proposal_link_submissions;
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL AND a._error <> 'submitted' THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  l := a._link;
  IF a._error = 'submitted' THEN
    SELECT * INTO sub FROM public.proposal_link_submissions WHERE link_id = l.id;
    RETURN jsonb_build_object('ok', true, 'state', 'submitted', 'protocol', sub.protocol, 'submitted_at', sub.submitted_at);
  END IF;
  IF l.status = 'pending' THEN UPDATE public.proposal_links SET status = 'opened', opened_at = now() WHERE id = l.id; END IF;
  PERFORM public.proposal_link_log(l.id, 'authenticated', _ip, _agent, jsonb_build_object('method', a._method));
  SELECT split_part(btrim(b.name), ' ', 1) INTO broker_first FROM public.brokers b WHERE b.id = l.broker_id;
  SELECT btrim(b.name) INTO manager_name FROM public.brokers b WHERE b.id = l.manager_broker_ids[1];
  RETURN jsonb_build_object('ok', true, 'state', 'open', 'method', a._method, 'link', jsonb_build_object(
    'kind', l.kind, 'property_code', l.property_code, 'property_address', l.property_address, 'asking_value', l.asking_value,
    'proponent_name', l.proponent_name, 'proponent_phone', l.proponent_phone, 'proponent_email', l.proponent_email, 'proponent_cpf', l.proponent_cpf,
    'broker_name', (SELECT btrim(b.name) FROM public.brokers b WHERE b.id = l.broker_id), 'broker_first_name', broker_first, 'manager_name', manager_name,
    'expires_at', l.expires_at));
END;
$$;

CREATE OR REPLACE FUNCTION public.proposal_link_finish(
  _token text, _cpf text, _code text, _form jsonb, _protocol text, _signature_path text, _selfie_path text, _pdf_path text, _pdf_sha256 text, _seal_sha256 text,
  _signature_kind text, _ip text, _agent text, _submitted_at timestamptz, _otp_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; f jsonb; offer jsonb; pid uuid; terms text; proposal_status text := 'formalizada'; lead_path text; lead_moved boolean := false; eff_code text; eff_address text;
        contact jsonb; sig_level text := 'simple';
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', CASE WHEN a._error = 'submitted' THEN 'Esta proposta já foi enviada.' ELSE a._error END); END IF;
  l := a._link;
  IF _protocol !~ '^PRP-[0-9]{6}-[0-9A-F]{6}$' THEN RAISE EXCEPTION 'Protocolo inválido.'; END IF;
  IF _pdf_sha256 !~ '^[0-9a-f]{64}$' OR _seal_sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Lacre inválido.'; END IF;
  IF coalesce(_signature_path, '') NOT LIKE l.id::text || '/%' OR coalesce(_selfie_path, '') NOT LIKE l.id::text || '/%' THEN RAISE EXCEPTION 'Arquivos da assinatura ausentes.'; END IF;
  IF l.broker_id IS NULL THEN RAISE EXCEPTION 'O corretor responsável deste link não existe mais.'; END IF;
  f := public.proposal_link_clean_form(_form);
  offer := f -> 'offer';
  IF _otp_id IS NOT NULL THEN
    contact := public.proposal_link_otp_status(l.id, _otp_id, f -> 'proponent' ->> 'email', f -> 'proponent' ->> 'phone');
    IF NOT coalesce((contact ->> 'ok')::boolean, false) THEN RAISE EXCEPTION '%', coalesce(contact ->> 'error', 'Confirmação do contato inválida ou vencida. Peça um novo código.'); END IF;
    sig_level := 'advanced';
    f := f || jsonb_build_object('contact_verified', contact - 'ok');
  END IF;
  -- O link e o código de acesso foram entregues pelo sistema direto ao contato cadastrado pelo corretor (que não conhece o código): avançada.
  IF sig_level <> 'advanced' AND l.code_private AND (l.code_delivery ? 'whatsapp' OR l.code_delivery ? 'email') THEN
    sig_level := 'advanced';
    f := f || jsonb_build_object('code_delivery', l.code_delivery);
  END IF;
  eff_code := coalesce(nullif(l.property_code, ''), nullif(f -> 'property' ->> 'code', ''));
  eff_address := coalesce(nullif(l.property_address, ''), nullif(f -> 'property' ->> 'address', ''));
  terms := left(concat_ws(E'\n',
    'Forma de pagamento: ' || (offer ->> 'payment_method'),
    CASE WHEN coalesce(offer ->> 'financing', '') <> '' THEN 'Financiamento: ' || (offer ->> 'financing') END,
    CASE WHEN coalesce(offer ->> 'fgts', '') <> '' THEN 'FGTS: ' || (offer ->> 'fgts') END,
    CASE WHEN coalesce(offer ->> 'deadline_days', '') <> '' THEN 'Prazo para pagamento/escritura: ' || (offer ->> 'deadline_days') END,
    nullif(offer ->> 'conditions_text', '')), 3000);

  INSERT INTO public.proposal_link_submissions (link_id, protocol, form, signature_path, selfie_path, pdf_path, pdf_sha256, seal_sha256, signature_kind, auth_method, signature_level, ip, user_agent, submitted_at)
  VALUES (l.id, _protocol, f, _signature_path, _selfie_path, _pdf_path, _pdf_sha256, _seal_sha256, left(_signature_kind, 20), a._method, sig_level, left(_ip, 80), left(_agent, 300), coalesce(_submitted_at, now()));

  INSERT INTO public.purchase_proposals (broker_id, created_by, property_code, property_address, buyer_name, asking_value, offered_value, down_payment, payment_terms,
                                         proposal_date, valid_until, status, notes, attachment_path, attachment_name, is_fifty, fifty_broker_id, lead_id, manager_broker_ids)
  VALUES (l.broker_id, l.created_by, eff_code, eff_address, f -> 'proponent' ->> 'name', l.asking_value, (offer ->> 'value')::numeric, (offer ->> 'down_payment')::numeric, terms,
          (coalesce(_submitted_at, now()) AT TIME ZONE 'America/Sao_Paulo')::date, nullif(offer ->> 'valid_until', '')::date, proposal_status,
          left('Proposta enviada pelo cliente por link (protocolo ' || _protocol || ').' || coalesce(E'\n' || nullif(offer ->> 'notes', ''), ''), 2000),
          _pdf_path, 'Proposta assinada ' || _protocol || '.pdf', coalesce(array_length(l.co_broker_ids, 1), 0) > 0, l.co_broker_ids[1], l.lead_id, l.manager_broker_ids)
  RETURNING id INTO pid;

  UPDATE public.proposal_links SET status = 'submitted', submitted_at = coalesce(_submitted_at, now()), proposal_id = pid,
    proponent_name = left(f -> 'proponent' ->> 'name', 160), property_code = eff_code, property_address = eff_address WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'form_submitted', _ip, _agent, jsonb_build_object('protocol', _protocol));
  PERFORM public.proposal_link_log(l.id, 'selfie_captured', _ip, _agent, '{}'::jsonb);
  PERFORM public.proposal_link_log(l.id, 'signed', _ip, _agent, jsonb_build_object('signature_kind', left(_signature_kind, 20), 'signature_level', sig_level, 'pdf_sha256', _pdf_sha256, 'seal_sha256', _seal_sha256));

  IF l.lead_id IS NOT NULL THEN
    BEGIN
      lead_path := l.created_by::text || '/' || l.lead_id::text || '/proposta-assinada-' || _protocol || '.pdf';
      PERFORM set_config('eleve.proposal_link_finish', 'on', true);
      INSERT INTO public.lead_documents (lead_id, kind, storage_path, file_name, uploaded_by)
      VALUES (l.lead_id, 'proposal', lead_path, left('Proposta assinada ' || _protocol || '.pdf', 200), l.created_by);
      UPDATE public.leads SET stage = 'proposal', proposal_status = 'formalizada' WHERE id = l.lead_id AND stage IN ('new', 'contacted', 'visit');
      INSERT INTO public.lead_activities (lead_id, kind, body, actor) VALUES (l.lead_id, 'proposal_sent', left('Cliente preencheu e assinou a proposta pelo link (protocolo ' || _protocol || ').', 2000), NULL);
      lead_moved := true;
    EXCEPTION WHEN others THEN lead_moved := false;
    END;
    PERFORM set_config('eleve.proposal_link_finish', 'off', true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'protocol', _protocol, 'proposal_id', pid, 'link_id', l.id, 'broker_id', l.broker_id, 'created_by', l.created_by,
                            'property_code', eff_code, 'proponent_name', f -> 'proponent' ->> 'name', 'co_broker_ids', l.co_broker_ids, 'manager_broker_ids', l.manager_broker_ids,
                            'lead_id', l.lead_id, 'lead_document_path', CASE WHEN lead_moved THEN lead_path END, 'signature_level', sig_level);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz, uuid) TO service_role'; END IF; END $g$;

-- Gera o código de acesso de um link privado e o devolve SÓ ao service_role (Edge Function proposal-link-send), que o envia ao cliente.
CREATE OR REPLACE FUNCTION public.proposal_link_issue_code(_link_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.proposal_links; code text := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
                      + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0'); broker_first text;
BEGIN
  SELECT * INTO l FROM public.proposal_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND OR NOT l.code_private OR l.status NOT IN ('pending', 'opened') THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE public.proposal_links SET code_hash = public.esign_sha256(code || ':' || l.id::text), failed_attempts = 0, locked_until = NULL WHERE id = l.id;
  SELECT split_part(btrim(b.name), ' ', 1) INTO broker_first FROM public.brokers b WHERE b.id = l.broker_id;
  RETURN jsonb_build_object('ok', true, 'code', code, 'phone', l.proponent_phone, 'email', l.proponent_email, 'name', l.proponent_name, 'broker_first_name', broker_first,
                            'property_code', l.property_code, 'expires_at', l.expires_at);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_issue_code(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_issue_code(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_issue_code(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_issue_code(uuid) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.proposal_link_record_delivery(_link_id uuid, _channel text, _masked text, _ok boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _channel NOT IN ('whatsapp', 'email') THEN RETURN; END IF;
  IF _ok THEN
    UPDATE public.proposal_links SET code_delivery = code_delivery || jsonb_build_object(_channel, jsonb_build_object('at', now(), 'masked', left(_masked, 80))) WHERE id = _link_id;
    PERFORM public.proposal_link_log(_link_id, 'delivered', NULL, NULL, jsonb_build_object('channel', _channel, 'destination', left(_masked, 80)));
  ELSE
    PERFORM public.proposal_link_log(_link_id, 'delivery_failed', NULL, NULL, jsonb_build_object('channel', _channel));
  END IF;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_record_delivery(uuid, text, text, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_record_delivery(uuid, text, text, boolean) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_record_delivery(uuid, text, text, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_record_delivery(uuid, text, text, boolean) TO service_role'; END IF; END $g$;
