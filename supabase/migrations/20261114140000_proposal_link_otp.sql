-- Assinatura avançada (Lei 14.063/2020, art. 4º, II): o signatário confirma o seu contato (WhatsApp ou e-mail) com um código de uso único
-- enviado DIRETO a ele pelo sistema; o corretor nunca vê esse código. A assinatura só é gravada como "avançada" com a confirmação válida.

CREATE TABLE IF NOT EXISTS public.proposal_link_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.proposal_links(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  destination_hash text NOT NULL CHECK (destination_hash ~ '^[0-9a-f]{64}$'),
  destination_masked text NOT NULL,
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_link_otps_link_idx ON public.proposal_link_otps (link_id, created_at DESC);
ALTER TABLE public.proposal_link_otps ENABLE ROW LEVEL SECURITY;   -- sem política: só o service_role (Edge Function) acessa
REVOKE ALL ON public.proposal_link_otps FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.proposal_link_mask_destination(_channel text, _destination text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN _channel = 'email'
    THEN left(split_part(_destination, '@', 1), 1) || '***@' || split_part(_destination, '@', 2)
    ELSE '(' || left(public.esign_digits(_destination), 2) || ') *****-' || right(public.esign_digits(_destination), 4) END;
$$;

CREATE OR REPLACE FUNCTION public.proposal_link_destination_hash(_channel text, _destination text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT public.esign_sha256(CASE WHEN _channel = 'email' THEN lower(btrim(_destination)) ELSE public.esign_digits(_destination) END);
$$;

-- Gera o código (devolvido só à Edge Function, que o envia ao signatário) e guarda apenas o hash.
CREATE OR REPLACE FUNCTION public.proposal_link_otp_issue(_token text, _cpf text, _code text, _channel text, _destination text, _ip text, _agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; otp_id uuid := gen_random_uuid(); otp text; dest text := btrim(coalesce(_destination, ''));
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  l := a._link;
  IF _channel NOT IN ('whatsapp', 'email') THEN RETURN jsonb_build_object('ok', false, 'error', 'Canal inválido.'); END IF;
  IF _channel = 'email' AND dest !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN jsonb_build_object('ok', false, 'error', 'Informe um e-mail válido.'); END IF;
  IF _channel = 'whatsapp' AND char_length(public.esign_digits(dest)) NOT BETWEEN 10 AND 13 THEN RETURN jsonb_build_object('ok', false, 'error', 'Informe um telefone com DDD.'); END IF;
  IF EXISTS (SELECT 1 FROM public.proposal_link_otps WHERE link_id = l.id AND created_at > now() - interval '45 seconds') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Aguarde alguns segundos para pedir outro código.');
  END IF;
  IF (SELECT count(*) FROM public.proposal_link_otps WHERE link_id = l.id AND created_at > now() - interval '1 hour') >= 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muitos códigos solicitados. Tente novamente em alguns minutos.');
  END IF;
  otp := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
              + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
  INSERT INTO public.proposal_link_otps (id, link_id, channel, destination_hash, destination_masked, code_hash, expires_at)
  VALUES (otp_id, l.id, _channel, public.proposal_link_destination_hash(_channel, dest), public.proposal_link_mask_destination(_channel, dest),
          public.esign_sha256(otp || ':' || otp_id::text), now() + interval '10 minutes');
  PERFORM public.proposal_link_log(l.id, 'otp_sent', _ip, _agent, jsonb_build_object('channel', _channel, 'destination', public.proposal_link_mask_destination(_channel, dest)));
  RETURN jsonb_build_object('ok', true, 'otp_id', otp_id, 'otp', otp, 'masked', public.proposal_link_mask_destination(_channel, dest), 'expires_at', now() + interval '10 minutes');
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_issue(text, text, text, text, text, text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_otp_issue(text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_issue(text, text, text, text, text, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_otp_issue(text, text, text, text, text, text, text) TO service_role'; END IF; END $g$;

-- Confere o código digitado. 5 erros invalidam aquele código.
CREATE OR REPLACE FUNCTION public.proposal_link_otp_verify(_token text, _cpf text, _code text, _otp_id uuid, _otp text, _ip text, _agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; o public.proposal_link_otps;
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  l := a._link;
  SELECT * INTO o FROM public.proposal_link_otps WHERE id = _otp_id AND link_id = l.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Código inválido. Peça um novo código.'); END IF;
  IF o.verified_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'channel', o.channel, 'masked', o.destination_masked, 'verified_at', o.verified_at); END IF;
  IF o.expires_at < now() THEN RETURN jsonb_build_object('ok', false, 'error', 'Código vencido. Peça um novo código.'); END IF;
  IF o.attempts >= 5 THEN RETURN jsonb_build_object('ok', false, 'error', 'Muitas tentativas incorretas. Peça um novo código.'); END IF;
  IF o.code_hash <> public.esign_sha256(btrim(coalesce(_otp, '')) || ':' || o.id::text) THEN
    UPDATE public.proposal_link_otps SET attempts = attempts + 1 WHERE id = o.id;
    PERFORM public.proposal_link_log(l.id, 'otp_failed', _ip, _agent, jsonb_build_object('channel', o.channel));
    RETURN jsonb_build_object('ok', false, 'error', 'Código incorreto. Confira e tente de novo.');
  END IF;
  UPDATE public.proposal_link_otps SET verified_at = now() WHERE id = o.id;
  PERFORM public.proposal_link_log(l.id, 'otp_verified', _ip, _agent, jsonb_build_object('channel', o.channel, 'destination', o.destination_masked));
  RETURN jsonb_build_object('ok', true, 'channel', o.channel, 'masked', o.destination_masked, 'verified_at', now());
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_verify(text, text, text, uuid, text, text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_otp_verify(text, text, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_verify(text, text, text, uuid, text, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_otp_verify(text, text, text, uuid, text, text, text) TO service_role'; END IF; END $g$;

-- Situação da confirmação (sem consumir), usada pela Edge Function antes de montar o PDF. Devolve só o que vai no comprovante.
CREATE OR REPLACE FUNCTION public.proposal_link_otp_status(_link_id uuid, _otp_id uuid, _email text, _phone text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.proposal_link_otps;
BEGIN
  SELECT * INTO o FROM public.proposal_link_otps WHERE id = _otp_id AND link_id = _link_id AND verified_at IS NOT NULL AND verified_at > now() - interval '45 minutes';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Confirmação do contato inválida ou vencida. Peça um novo código.'); END IF;
  IF o.destination_hash <> public.proposal_link_destination_hash(o.channel, CASE WHEN o.channel = 'email' THEN _email ELSE _phone END) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'O contato confirmado não é o informado no formulário.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'channel', o.channel, 'masked', o.destination_masked, 'verified_at', o.verified_at);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_status(uuid, uuid, text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_otp_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_otp_status(uuid, uuid, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_otp_status(uuid, uuid, text, text) TO service_role'; END IF; END $g$;

-- proposal_link_finish passa a receber o código confirmado (opcional): com ele a assinatura é gravada como AVANÇADA; sem ele, como simples.
DROP FUNCTION IF EXISTS public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz);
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
