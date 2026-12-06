-- Revisão final da assinatura eletrônica:
--  9) selfie e foto do documento só entram se forem imagens de verdade (bytes iniciais de JPEG ou PNG e base64 válido), ANTES do hash de prova
--     e do evento "signed"; imagem inválida é recusada, então trilha, linha e nível dizem a mesma coisa;
-- 10) o PDF final continua gravado uma única vez, mas o gestor pode invalidá-lo (com motivo e trilha) para ser gerado de novo;
-- 11) o IP do cliente vem só de cf-connecting-ip (definido pela borda; o primeiro X-Forwarded-For é escrito pelo cliente). Sem esse cabeçalho
--     não há IP e, portanto, o limite de consultas não protege (falha aberta de propósito: nunca bloquear por um IP inventado);
-- extra) prorrogação de prazo com teto de 365 dias.
-- Aditiva e idempotente.

CREATE OR REPLACE FUNCTION public.esign_client_ip()
RETURNS text LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE headers json;
BEGIN
  BEGIN
    headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN headers := NULL;
  END;
  IF headers IS NULL THEN RETURN NULL; END IF;
  RETURN nullif(btrim(coalesce(headers->>'cf-connecting-ip', '')), '');
END;
$function$;

-- Imagem válida: data URL JPEG ou PNG, base64 decodificável, bytes iniciais coerentes com o tipo, tamanho mínimo e máximo.
CREATE OR REPLACE FUNCTION public.esign_image_ok(_data text, _max_chars integer, _min_bytes integer DEFAULT 200)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $function$
DECLARE kind text; raw bytea;
BEGIN
  IF _data IS NULL OR length(_data) > _max_chars THEN RETURN false; END IF;
  kind := substring(_data from '^data:image/(jpeg|png);base64,');
  IF kind IS NULL THEN RETURN false; END IF;
  BEGIN
    raw := decode(substring(_data from position(',' in _data) + 1), 'base64');
  EXCEPTION WHEN others THEN RETURN false;
  END;
  IF length(raw) < _min_bytes THEN RETURN false; END IF;
  IF kind = 'jpeg' THEN RETURN get_byte(raw, 0) = 255 AND get_byte(raw, 1) = 216 AND get_byte(raw, 2) = 255; END IF;
  RETURN get_byte(raw, 0) = 137 AND get_byte(raw, 1) = 80 AND get_byte(raw, 2) = 78 AND get_byte(raw, 3) = 71;
END;
$function$;

-- Rede de segurança: mesma regra no banco, para qualquer caminho que grave a assinatura.
CREATE OR REPLACE FUNCTION public.esign_sanitize_evidence()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'signed' AND OLD.status IS DISTINCT FROM 'signed' THEN
    IF NEW.selfie_jpg IS NOT NULL AND NOT public.esign_image_ok(NEW.selfie_jpg, 900000) THEN NEW.selfie_jpg := NULL; END IF;
    IF NEW.doc_front IS NOT NULL AND NOT public.esign_image_ok(NEW.doc_front, 1500000) THEN NEW.doc_front := NULL; END IF;
    IF NEW.doc_back IS NOT NULL AND NOT public.esign_image_ok(NEW.doc_back, 1500000) THEN NEW.doc_back := NULL; END IF;
  END IF;
  RETURN NEW;
END;
$function$;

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

-- ---------------------------------------------------------------------------------------------
-- 10) Invalidar o PDF final (só gestor, com motivo): o arquivo e o hash saem, a trilha registra quem, quando, por quê e o hash antigo.
--     As travas liberam a remoção apenas dentro desta função (variável de sessão local à transação).
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_guard_documents()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE regenerating boolean := coalesce(current_setting('eleve.esign_regenerate', true), '') = 'on';
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'completed' THEN RAISE EXCEPTION 'Documento concluído não pode ser excluído: a prova da assinatura fica guardada.'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.original_sha256 IS DISTINCT FROM OLD.original_sha256 OR NEW.verification_code IS DISTINCT FROM OLD.verification_code
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'O lacre do documento (hash, código e autor) não pode ser alterado.';
  END IF;
  IF OLD.status = 'completed' THEN
    IF (to_jsonb(NEW) - 'final_sha256') IS DISTINCT FROM (to_jsonb(OLD) - 'final_sha256')
       OR (OLD.final_sha256 IS NOT NULL AND NEW.final_sha256 IS DISTINCT FROM OLD.final_sha256 AND NOT (regenerating AND NEW.final_sha256 IS NULL)) THEN
      RAISE EXCEPTION 'Documento concluído está travado e não pode ser alterado.';
    END IF;
  ELSIF OLD.status IN ('cancelled', 'refused') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.expires_at IS DISTINCT FROM OLD.expires_at) THEN
    RAISE EXCEPTION 'Documento encerrado não pode ser reaberto.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_guard_files()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Arquivos do documento são imutáveis: o original e o final não podem ser substituídos.'; END IF;
  IF OLD.kind = 'final' AND coalesce(current_setting('eleve.esign_regenerate', true), '') = 'on' THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id AND d.status = 'completed') THEN
    RAISE EXCEPTION 'Arquivos de documento concluído não podem ser apagados.';
  END IF;
  RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_invalidate_final(_document_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents; why text := nullif(btrim(coalesce(_reason, '')), '');
BEGIN
  IF NOT public.eleve_is_gestor() THEN RAISE EXCEPTION 'Só o gestor pode invalidar o PDF final.' USING ERRCODE = '42501'; END IF;
  IF why IS NULL OR length(why) < 10 THEN RAISE EXCEPTION 'Explique o motivo (pelo menos 10 caracteres).'; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = _document_id FOR UPDATE;
  IF NOT FOUND OR d.status <> 'completed' OR d.final_sha256 IS NULL THEN RAISE EXCEPTION 'Este documento não tem PDF final para invalidar.'; END IF;
  PERFORM set_config('eleve.esign_regenerate', 'on', true);
  DELETE FROM public.esign_files WHERE document_id = _document_id AND kind = 'final';
  UPDATE public.esign_documents SET final_sha256 = NULL WHERE id = _document_id;
  PERFORM set_config('eleve.esign_regenerate', 'off', true);
  PERFORM public.esign_log(_document_id, NULL, 'final_invalidated', jsonb_build_object('previous_sha256', d.final_sha256, 'reason', left(why, 500), 'by', (SELECT auth.uid())));
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- extra) Prorrogação com teto de 365 dias
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_extend_deadline(_document_id uuid, _expires_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents;
BEGIN
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = '42501'; END IF;
  IF _expires_at IS NULL OR _expires_at <= now() THEN RAISE EXCEPTION 'A nova validade precisa ser uma data futura.'; END IF;
  IF _expires_at > now() + interval '365 days' THEN RAISE EXCEPTION 'A validade pode ser prorrogada em no máximo 365 dias a partir de hoje.'; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = _document_id FOR UPDATE;
  IF d.status NOT IN ('pending', 'in_progress') THEN RAISE EXCEPTION 'Só é possível prorrogar documentos ainda em andamento.'; END IF;
  UPDATE public.esign_documents SET expires_at = _expires_at WHERE id = _document_id;
  PERFORM public.esign_log(_document_id, NULL, 'deadline_extended', jsonb_build_object('from', d.expires_at, 'to', _expires_at));
END;
$function$;

REVOKE ALL ON FUNCTION public.esign_image_ok(text, integer, integer), public.esign_client_ip() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.esign_invalidate_final(uuid, text), public.esign_extend_deadline(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.esign_invalidate_final(uuid, text), public.esign_extend_deadline(uuid, timestamptz) TO authenticated;
DO $g$ BEGIN IF to_regprocedure('public.esign_sign(text, text, text, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_sign(text, text, text, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.esign_sign(text, text, text, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.esign_sign(text, text, text, jsonb) TO anon, authenticated'; END IF; END $g$;
REVOKE ALL ON FUNCTION public.esign_guard_documents(), public.esign_guard_files(), public.esign_sanitize_evidence() FROM PUBLIC, anon, authenticated;
