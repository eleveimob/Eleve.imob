-- Assinatura eletrônica (menu "Assinatura eletrônica"): confirmação do contato do signatário por código de uso único (WhatsApp ou e-mail),
-- como na proposta por link. O código vai para o contato CADASTRADO pelo remetente para aquele signatário; o remetente não o vê (só o hash fica no banco).
-- Assinaturas feitas a partir de 14/11/2026 só são "avançadas" com o contato confirmado; as anteriores mantêm a regra antiga (selfie ou documento).

ALTER TABLE public.esign_signers ADD COLUMN IF NOT EXISTS contact_verified jsonb;
GRANT SELECT (contact_verified) ON public.esign_signers TO authenticated;

CREATE TABLE IF NOT EXISTS public.esign_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signer_id uuid NOT NULL REFERENCES public.esign_signers(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  destination_hash text NOT NULL CHECK (destination_hash ~ '^[0-9a-f]{64}$'),
  destination_masked text NOT NULL,
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_otps_signer_idx ON public.esign_otps (signer_id, created_at DESC);
ALTER TABLE public.esign_otps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.esign_otps FROM PUBLIC, anon, authenticated;

-- Contatos do signatário (mascarados) em que dá para receber o código. Só service_role (Edge Function esign-otp).
CREATE OR REPLACE FUNCTION public.esign_otp_options(_token text, _cpf text, _code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  RETURN jsonb_build_object('ok', true,
    'whatsapp', CASE WHEN char_length(public.esign_digits(coalesce(s.phone, ''))) BETWEEN 10 AND 13 THEN public.proposal_link_mask_destination('whatsapp', s.phone) END,
    'email', CASE WHEN coalesce(s.email, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN public.proposal_link_mask_destination('email', s.email) END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_otp_issue(_token text, _cpf text, _code text, _channel text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers; otp_id uuid := gen_random_uuid(); otp text; dest text;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  IF s.status = 'signed' THEN RETURN jsonb_build_object('ok', false, 'error', 'Você já concluiu este documento.'); END IF;
  IF _channel NOT IN ('whatsapp', 'email') THEN RETURN jsonb_build_object('ok', false, 'error', 'Canal inválido.'); END IF;
  dest := CASE WHEN _channel = 'email' THEN s.email ELSE s.phone END;
  IF coalesce(btrim(dest), '') = '' OR (_channel = 'email' AND dest !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') OR (_channel = 'whatsapp' AND char_length(public.esign_digits(dest)) NOT BETWEEN 10 AND 13) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'O remetente não cadastrou este contato para você. Use o outro canal ou peça a ele para corrigir.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.esign_otps WHERE signer_id = s.id AND created_at > now() - interval '45 seconds') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Aguarde alguns segundos para pedir outro código.');
  END IF;
  IF (SELECT count(*) FROM public.esign_otps WHERE signer_id = s.id AND created_at > now() - interval '1 hour') >= 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muitos códigos solicitados. Tente novamente em alguns minutos.');
  END IF;
  otp := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
              + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
  INSERT INTO public.esign_otps (id, signer_id, channel, destination_hash, destination_masked, code_hash, expires_at)
  VALUES (otp_id, s.id, _channel, public.proposal_link_destination_hash(_channel, dest), public.proposal_link_mask_destination(_channel, dest),
          public.esign_sha256(otp || ':' || otp_id::text), now() + interval '10 minutes');
  PERFORM public.esign_log(s.document_id, s.id, 'otp_sent', jsonb_build_object('channel', _channel, 'destination', public.proposal_link_mask_destination(_channel, dest)));
  RETURN jsonb_build_object('ok', true, 'otp_id', otp_id, 'otp', otp, 'destination', dest, 'masked', public.proposal_link_mask_destination(_channel, dest), 'expires_at', now() + interval '10 minutes');
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_otp_verify(_token text, _cpf text, _code text, _otp_id uuid, _otp text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers; o public.esign_otps;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  SELECT * INTO o FROM public.esign_otps WHERE id = _otp_id AND signer_id = s.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Código inválido. Peça um novo código.'); END IF;
  IF o.verified_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'channel', o.channel, 'masked', o.destination_masked, 'verified_at', o.verified_at); END IF;
  IF o.expires_at < now() THEN RETURN jsonb_build_object('ok', false, 'error', 'Código vencido. Peça um novo código.'); END IF;
  IF o.attempts >= 5 THEN RETURN jsonb_build_object('ok', false, 'error', 'Muitas tentativas incorretas. Peça um novo código.'); END IF;
  IF o.code_hash <> public.esign_sha256(btrim(coalesce(_otp, '')) || ':' || o.id::text) THEN
    UPDATE public.esign_otps SET attempts = attempts + 1 WHERE id = o.id;
    PERFORM public.esign_log(s.document_id, s.id, 'otp_failed', jsonb_build_object('channel', o.channel));
    RETURN jsonb_build_object('ok', false, 'error', 'Código incorreto. Confira e tente de novo.');
  END IF;
  UPDATE public.esign_otps SET verified_at = now() WHERE id = o.id;
  PERFORM public.esign_log(s.document_id, s.id, 'otp_verified', jsonb_build_object('channel', o.channel, 'destination', o.destination_masked));
  RETURN jsonb_build_object('ok', true, 'channel', o.channel, 'masked', o.destination_masked, 'verified_at', now());
END;
$function$;

REVOKE ALL ON FUNCTION public.esign_otp_options(text, text, text), public.esign_otp_issue(text, text, text, text), public.esign_otp_verify(text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.esign_otp_options(text, text, text), public.esign_otp_issue(text, text, text, text), public.esign_otp_verify(text, text, text, uuid, text) TO service_role;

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
  otp_id uuid := nullif(_payload->>'otp_id', '')::uuid; otp_row public.esign_otps; contact jsonb;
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
  -- Confirmação do contato por código de uso único (assinatura avançada). Opcional aqui; sem ela o nível gravado é simples.
  IF otp_id IS NOT NULL THEN
    SELECT * INTO otp_row FROM public.esign_otps WHERE id = otp_id AND signer_id = s.id AND verified_at IS NOT NULL AND verified_at > now() - interval '45 minutes';
    IF NOT FOUND THEN RAISE EXCEPTION 'Confirmação do contato inválida ou vencida. Peça um novo código.'; END IF;
    IF otp_row.destination_hash <> public.proposal_link_destination_hash(otp_row.channel, CASE WHEN otp_row.channel = 'email' THEN s.email ELSE s.phone END) THEN
      RAISE EXCEPTION 'O contato confirmado mudou. Peça um novo código.';
    END IF;
    contact := jsonb_build_object('channel', otp_row.channel, 'masked', otp_row.destination_masked, 'verified_at', otp_row.verified_at);
  END IF;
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
    user_agent = public.esign_client_agent(), signer_hash = proof, contact_verified = contact WHERE id = s.id;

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

  PERFORM public.esign_log(d.id, s.id, 'signed', jsonb_build_object('proof', proof, 'geo', geo_data IS NOT NULL, 'selfie', selfie IS NOT NULL, 'document_photo', front IS NOT NULL, 'attachments', att_count, 'kind', s.kind, 'contact_verified', contact IS NOT NULL));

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
    WHEN EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = _document_id AND s.kind = 'signer' AND s.status = 'signed'
                 AND NOT (s.contact_verified IS NOT NULL
                          OR (s.signed_at < timestamptz '2026-11-14 00:00:00-03' AND (s.selfie_jpg IS NOT NULL OR s.doc_front IS NOT NULL)))) THEN 'simple'
    ELSE 'advanced' END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.esign_signature_level(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_signature_level(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
