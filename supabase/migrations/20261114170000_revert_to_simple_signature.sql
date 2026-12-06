-- Volta as assinaturas ao comportamento anterior: o código de acesso é do corretor, a assinatura é "simples" (proposta) e a regra antiga de nível vale no menu
-- Assinatura eletrônica (avançada = selfie ou documento). Remove o código de uso único no meio da assinatura e os registros de entrega.
-- O envio opcional do link e do código por WhatsApp/e-mail (Edge Function proposal-link-send) continua, sem mudar o nível da assinatura.

CREATE OR REPLACE FUNCTION public.esign_sign(_token text, _cpf text, _code text, _payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  a record; s public.esign_signers; d public.esign_documents; f public.esign_fields;
  sig text := _payload->>'signature_png'; rub text := _payload->>'rubrica_png'; selfie text := nullif(_payload->>'selfie_jpg', '');
  front text := nullif(_payload->>'doc_front', ''); back text := nullif(_payload->>'doc_back', ''); consent text := left(coalesce(_payload->>'consent_text', ''), 3000);
  geo_data jsonb := _payload->'geo'; stamp timestamptz := now(); proof text; finished boolean;
  vals jsonb := CASE WHEN jsonb_typeof(_payload->'values') = 'object' THEN _payload->'values' ELSE '{}'::jsonb END;
  atts jsonb := CASE WHEN jsonb_typeof(_payload->'attachments') = 'array' THEN _payload->'attachments' ELSE '[]'::jsonb END;
  att jsonb; att_data text; att_mime text; att_field uuid; att_total integer := 0; att_count integer := 0; extra_count integer := 0;
  has_fields boolean; fvalue text; choices jsonb; field_ok boolean;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  SELECT * INTO d FROM public.esign_documents WHERE id = s.document_id FOR UPDATE;
  IF s.kind = 'cc' THEN RAISE EXCEPTION 'Você recebe apenas uma cópia deste documento e não precisa assinar.'; END IF;
  IF s.status = 'signed' THEN RAISE EXCEPTION 'Você já concluiu este documento.'; END IF;
  IF d.signing_order AND EXISTS (SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.kind IN ('signer', 'viewer') AND o.order_index < s.order_index AND o.status <> 'signed') THEN
    RAISE EXCEPTION 'Ainda não é a sua vez: este documento segue ordem de assinatura.';
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.esign_fields x WHERE x.signer_id = s.id) INTO has_fields;

  -- Selfie e documento: o que for enviado precisa ser imagem de verdade (recusa em vez de ignorar, para a trilha não afirmar o que a linha não tem).
  IF selfie IS NOT NULL AND NOT public.esign_image_ok(selfie, 900000) THEN RAISE EXCEPTION 'A selfie enviada não é uma imagem válida (JPEG ou PNG). Tire a foto de novo.'; END IF;
  IF front IS NOT NULL AND NOT public.esign_image_ok(front, 1500000) THEN RAISE EXCEPTION 'A foto do documento (frente) não é uma imagem válida (JPEG ou PNG). Envie de novo.'; END IF;
  IF back IS NOT NULL AND NOT public.esign_image_ok(back, 1500000) THEN RAISE EXCEPTION 'A foto do documento (verso) não é uma imagem válida (JPEG ou PNG). Envie de novo ou remova.'; END IF;

  IF s.kind = 'signer' THEN
    IF (NOT has_fields OR EXISTS (SELECT 1 FROM public.esign_fields x WHERE x.signer_id = s.id AND x.type = 'signature'))
       AND (sig IS NULL OR sig !~ '^data:image/(png|jpeg);base64,' OR length(sig) > 600000) THEN RAISE EXCEPTION 'Adote a sua assinatura.'; END IF;
    IF (d.require_rubrica OR EXISTS (SELECT 1 FROM public.esign_fields x WHERE x.signer_id = s.id AND x.type = 'initials' AND x.required))
       AND (rub IS NULL OR rub !~ '^data:image/(png|jpeg);base64,' OR length(rub) > 300000) THEN RAISE EXCEPTION 'Adote a sua rubrica.'; END IF;
  END IF;
  IF s.require_selfie AND selfie IS NULL THEN RAISE EXCEPTION 'A selfie é obrigatória para este documento.'; END IF;
  IF s.require_document AND front IS NULL THEN RAISE EXCEPTION 'Envie a foto do documento de identidade.'; END IF;
  IF length(consent) < 20 THEN RAISE EXCEPTION 'É preciso aceitar os termos da assinatura eletrônica.'; END IF;
  IF geo_data IS NOT NULL AND jsonb_typeof(geo_data) <> 'object' THEN geo_data := NULL; END IF;

  FOR f IN SELECT * FROM public.esign_fields x WHERE x.signer_id = s.id LOOP
    fvalue := vals->>(f.id::text);
    field_ok := true;
    IF f.required THEN
      IF f.type = 'text' THEN field_ok := length(btrim(coalesce(fvalue, ''))) > 0;
      ELSIF f.type = 'checkbox' THEN field_ok := fvalue = 'true';
      ELSIF f.type = 'dropdown' THEN field_ok := length(btrim(coalesce(fvalue, ''))) > 0;
      ELSIF f.type = 'attachment' THEN
        field_ok := EXISTS (SELECT 1 FROM jsonb_array_elements(atts) e WHERE e->>'field_id' = f.id::text);
      END IF;
      IF NOT field_ok THEN RAISE EXCEPTION 'Preencha o campo obrigatório%.', CASE WHEN f.label IS NOT NULL THEN ' "' || f.label || '"' ELSE '' END; END IF;
    END IF;
    IF f.type = 'dropdown' AND coalesce(fvalue, '') <> '' THEN
      choices := coalesce(f.options->'choices', '[]'::jsonb);
      IF NOT (choices @> to_jsonb(fvalue)) THEN RAISE EXCEPTION 'Escolha uma opção válida na lista.'; END IF;
    END IF;
  END LOOP;

  FOR att IN SELECT * FROM jsonb_array_elements(atts) LOOP
    att_count := att_count + 1;
    IF att_count > 12 THEN RAISE EXCEPTION 'No máximo 12 anexos.'; END IF;
    att_data := att->>'data';
    att_mime := substring(att_data from '^data:([a-z/+.-]+);base64,');
    IF att_mime IS NULL OR att_mime NOT IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') THEN RAISE EXCEPTION 'Anexos aceitos: PDF, JPG, PNG ou WEBP.'; END IF;
    IF length(att_data) > 9000000 THEN RAISE EXCEPTION 'Cada anexo pode ter até cerca de 6 MB.'; END IF;
    att_total := att_total + length(att_data);
    IF att_total > 24000000 THEN RAISE EXCEPTION 'O total dos anexos passou do limite.'; END IF;
    att_field := NULL;
    IF coalesce(att->>'field_id', '') <> '' THEN
      SELECT x.id INTO att_field FROM public.esign_fields x WHERE x.id = (att->>'field_id')::uuid AND x.signer_id = s.id AND x.type = 'attachment';
      IF att_field IS NULL THEN RAISE EXCEPTION 'Anexo enviado para um campo inválido.'; END IF;
    ELSE
      extra_count := extra_count + 1;
      IF NOT s.allow_attachments THEN RAISE EXCEPTION 'Este documento não aceita anexos extras.'; END IF;
    END IF;
  END LOOP;
  IF extra_count < s.attachments_required THEN RAISE EXCEPTION 'Envie pelo menos % anexo(s) solicitado(s).', s.attachments_required; END IF;

  proof := public.esign_sha256(d.original_sha256 || '|' || s.id::text || '|' || s.cpf || '|' || public.esign_sha256(coalesce(sig, '')) || '|' ||
                               public.esign_sha256(coalesce(selfie, '')) || '|' || to_char(stamp AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US'));
  UPDATE public.esign_signers SET status = 'signed', signed_at = stamp, signature_png = sig,
    rubrica_png = CASE WHEN s.kind = 'signer' THEN rub ELSE NULL END,
    selfie_jpg = selfie, doc_front = front, doc_back = back, consent_text = consent, geo = geo_data, ip = public.esign_client_ip(),
    user_agent = public.esign_client_agent(), signer_hash = proof WHERE id = s.id;

  FOR f IN SELECT * FROM public.esign_fields x WHERE x.signer_id = s.id LOOP
    UPDATE public.esign_fields SET filled_at = stamp, value = CASE f.type
      WHEN 'date_signed' THEN to_char(stamp AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY')
      WHEN 'full_name' THEN s.name
      WHEN 'signature' THEN 'signed' WHEN 'initials' THEN 'signed'
      WHEN 'attachment' THEN NULL
      ELSE left(vals->>(f.id::text), 500) END
    WHERE id = f.id;
  END LOOP;

  FOR att IN SELECT * FROM jsonb_array_elements(atts) LOOP
    att_data := att->>'data';
    INSERT INTO public.esign_attachments (document_id, signer_id, field_id, name, mime, size_bytes, sha256, data_base64)
    VALUES (d.id, s.id, nullif(att->>'field_id', '')::uuid, left(coalesce(nullif(btrim(att->>'name'), ''), 'anexo'), 160),
            substring(att_data from '^data:([a-z/+.-]+);base64,'), (length(att_data) * 3) / 4, public.esign_sha256(att_data),
            substring(att_data from position(',' in att_data) + 1));
  END LOOP;

  PERFORM public.esign_log(d.id, s.id, 'signed', jsonb_build_object('proof', proof, 'geo', geo_data IS NOT NULL, 'selfie', selfie IS NOT NULL, 'document_photo', front IS NOT NULL, 'attachments', att_count, 'kind', s.kind));

  finished := NOT EXISTS (SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.kind IN ('signer', 'viewer') AND o.status <> 'signed');
  IF finished THEN
    UPDATE public.esign_documents SET status = 'completed', completed_at = stamp WHERE id = d.id;
    PERFORM public.esign_log(d.id, NULL, 'completed', '{}'::jsonb);
  ELSE
    UPDATE public.esign_documents SET status = 'in_progress' WHERE id = d.id AND status = 'pending';
  END IF;
  RETURN jsonb_build_object('ok', true, 'completed', finished, 'proof', proof, 'signed_at', stamp);
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.esign_sign(text, text, text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_sign(text, text, text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.esign_sign(text, text, text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.esign_sign(text, text, text, jsonb) TO anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.esign_signature_level(_document_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = _document_id AND s.kind = 'signer' AND s.status = 'signed') THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = _document_id AND s.kind = 'signer' AND s.status = 'signed' AND s.selfie_jpg IS NULL AND s.doc_front IS NULL) THEN 'simple'
    ELSE 'advanced' END;
$function$;

DROP FUNCTION IF EXISTS public.esign_otp_options(text, text, text);
DROP FUNCTION IF EXISTS public.esign_otp_issue(text, text, text, text);
DROP FUNCTION IF EXISTS public.esign_otp_verify(text, text, text, uuid, text);
DROP TABLE IF EXISTS public.esign_otps;
ALTER TABLE public.esign_signers DROP COLUMN IF EXISTS contact_verified;

DROP FUNCTION IF EXISTS public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz, uuid);
CREATE OR REPLACE FUNCTION public.proposal_link_finish(
  _token text, _cpf text, _code text, _form jsonb, _protocol text, _signature_path text, _selfie_path text, _pdf_path text, _pdf_sha256 text, _seal_sha256 text,
  _signature_kind text, _ip text, _agent text, _submitted_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; f jsonb; offer jsonb; pid uuid; terms text; proposal_status text := 'formalizada'; lead_path text; lead_moved boolean := false; eff_code text; eff_address text;
        sig_level text := 'simple';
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
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) TO service_role'; END IF; END $g$;

DROP FUNCTION IF EXISTS public.proposal_link_otp_issue(text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.proposal_link_otp_verify(text, text, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.proposal_link_otp_status(uuid, uuid, text, text);
DROP TABLE IF EXISTS public.proposal_link_otps;
DROP FUNCTION IF EXISTS public.proposal_link_issue_code(uuid);
DROP FUNCTION IF EXISTS public.proposal_link_record_delivery(uuid, text, text, boolean);
DROP FUNCTION IF EXISTS public.proposal_link_mask_destination(text, text);
DROP FUNCTION IF EXISTS public.proposal_link_destination_hash(text, text);
ALTER TABLE public.proposal_links DROP COLUMN IF EXISTS code_delivery;
