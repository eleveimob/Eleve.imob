-- Assinatura eletrônica no estilo DocuSign: campos posicionados no documento por destinatário (assinatura, rubrica,
-- data, nome, texto, caixa de seleção, lista e anexo), destinatários que só recebem cópia ou só visualizam,
-- ordem de assinatura com etapas paralelas, anexos enviados pelo signatário (imagens e PDFs) e modelos reutilizáveis.

ALTER TABLE public.esign_signers
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'signer' CHECK (kind IN ('signer', 'cc', 'viewer')),
  ADD COLUMN IF NOT EXISTS allow_attachments boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS attachments_required integer NOT NULL DEFAULT 0 CHECK (attachments_required BETWEEN 0 AND 10);

CREATE TABLE IF NOT EXISTS public.esign_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  signer_id uuid NOT NULL REFERENCES public.esign_signers(id) ON DELETE CASCADE,
  page integer NOT NULL CHECK (page >= 1),
  x numeric NOT NULL CHECK (x >= 0 AND x <= 1),
  y numeric NOT NULL CHECK (y >= 0 AND y <= 1),
  w numeric NOT NULL CHECK (w > 0 AND w <= 1),
  h numeric NOT NULL CHECK (h > 0 AND h <= 1),
  type text NOT NULL CHECK (type IN ('signature', 'initials', 'date_signed', 'full_name', 'text', 'checkbox', 'dropdown', 'attachment')),
  required boolean NOT NULL DEFAULT true,
  label text,
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  value text,
  filled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_fields_document_idx ON public.esign_fields (document_id, page);
CREATE INDEX IF NOT EXISTS esign_fields_signer_idx ON public.esign_fields (signer_id);

CREATE TABLE IF NOT EXISTS public.esign_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  signer_id uuid NOT NULL REFERENCES public.esign_signers(id) ON DELETE CASCADE,
  field_id uuid REFERENCES public.esign_fields(id) ON DELETE SET NULL,
  name text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL DEFAULT 0,
  sha256 text NOT NULL,
  data_base64 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_attachments_document_idx ON public.esign_attachments (document_id);

CREATE TABLE IF NOT EXISTS public.esign_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  description text,
  doc_type text NOT NULL DEFAULT 'outro',
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  page_count integer NOT NULL DEFAULT 0,
  file_base64 text NOT NULL,
  sha256 text NOT NULL,
  signing_order boolean NOT NULL DEFAULT false,
  require_rubrica boolean NOT NULL DEFAULT true,
  recipients jsonb NOT NULL DEFAULT '[]'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE public.esign_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esign_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esign_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "esign_fields_read" ON public.esign_fields;
CREATE POLICY "esign_fields_read" ON public.esign_fields FOR SELECT TO authenticated USING (public.esign_can_see(document_id));
DROP POLICY IF EXISTS "esign_attachments_read" ON public.esign_attachments;
CREATE POLICY "esign_attachments_read" ON public.esign_attachments FOR SELECT TO authenticated USING (public.esign_can_see(document_id));

DROP POLICY IF EXISTS "esign_templates_all" ON public.esign_templates;
CREATE POLICY "esign_templates_all" ON public.esign_templates FOR ALL TO authenticated
USING (public.esign_is_staff() AND (created_by = (SELECT auth.uid()) OR public.eleve_is_gestor()))
WITH CHECK (public.esign_is_staff() AND created_by = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Criação do documento com destinatários e campos
-- ---------------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.esign_create_document(text, text, text, boolean, boolean, timestamptz, text, text, integer, jsonb);

CREATE OR REPLACE FUNCTION public.esign_create_document(
  _title text, _doc_type text, _message text, _signing_order boolean, _require_rubrica boolean,
  _expires_at timestamptz, _file_base64 text, _sha256 text, _page_count integer, _signers jsonb, _fields jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  doc_id uuid := gen_random_uuid();
  code text;
  item jsonb;
  fld jsonb;
  position integer := 0;
  token text;
  access_code text;
  bytes bytea;
  signer_id uuid;
  signer_ids uuid[] := '{}';
  signer_kinds text[] := '{}';
  rkind text;
  out jsonb := '[]'::jsonb;
  pages integer := greatest(coalesce(_page_count, 0), 0);
  idx integer;
  ftype text;
BEGIN
  IF NOT public.esign_is_staff() THEN RAISE EXCEPTION 'Você não tem permissão para criar documentos para assinatura.' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_title, ''))) = 0 THEN RAISE EXCEPTION 'Informe o título do documento.'; END IF;
  IF _file_base64 IS NULL OR length(_file_base64) < 100 OR length(_file_base64) > 16000000 THEN RAISE EXCEPTION 'O PDF é inválido ou maior que 12 MB.'; END IF;
  IF _sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Impressão digital do arquivo inválida.'; END IF;
  IF jsonb_typeof(_signers) <> 'array' OR jsonb_array_length(_signers) = 0 THEN RAISE EXCEPTION 'Inclua ao menos um destinatário.'; END IF;
  IF jsonb_array_length(_signers) > 20 THEN RAISE EXCEPTION 'No máximo 20 destinatários por documento.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_signers) s WHERE coalesce(s->>'kind', 'signer') IN ('signer', 'viewer')) THEN
    RAISE EXCEPTION 'Inclua pelo menos um destinatário que assina ou visualiza o documento.';
  END IF;
  IF _expires_at IS NOT NULL AND _expires_at <= now() THEN RAISE EXCEPTION 'A validade precisa ser uma data futura.'; END IF;
  IF jsonb_typeof(coalesce(_fields, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(_fields, '[]'::jsonb)) > 300 THEN RAISE EXCEPTION 'Campos inválidos (máximo de 300).'; END IF;

  code := upper(encode(extensions.gen_random_bytes(6), 'hex'));
  code := substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
  INSERT INTO public.esign_documents (id, verification_code, title, doc_type, message, signing_order, require_rubrica, expires_at, original_sha256, page_count, created_by)
  VALUES (doc_id, code, btrim(_title), coalesce(nullif(btrim(_doc_type), ''), 'outro'), nullif(btrim(coalesce(_message, '')), ''), coalesce(_signing_order, false),
          coalesce(_require_rubrica, true), _expires_at, _sha256, pages, (SELECT auth.uid()));
  INSERT INTO public.esign_files (document_id, kind, data_base64, sha256) VALUES (doc_id, 'original', _file_base64, _sha256);

  FOR item IN SELECT * FROM jsonb_array_elements(_signers) LOOP
    position := position + 1;
    rkind := coalesce(nullif(item->>'kind', ''), 'signer');
    IF rkind NOT IN ('signer', 'cc', 'viewer') THEN RAISE EXCEPTION 'Tipo de destinatário inválido.'; END IF;
    IF length(btrim(coalesce(item->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Informe o nome de todos os destinatários.'; END IF;
    IF NOT public.esign_valid_cpf(item->>'cpf') THEN RAISE EXCEPTION 'CPF inválido para %.', item->>'name'; END IF;
    token := encode(extensions.gen_random_bytes(24), 'hex');
    bytes := extensions.gen_random_bytes(4);
    access_code := lpad(((get_byte(bytes, 0) * 16777216::bigint + get_byte(bytes, 1) * 65536 + get_byte(bytes, 2) * 256 + get_byte(bytes, 3)) % 1000000)::text, 6, '0');
    signer_id := gen_random_uuid();
    INSERT INTO public.esign_signers (id, document_id, order_index, name, email, phone, cpf, role, kind, token_hash, access_code_hash, require_selfie, require_document, allow_attachments, attachments_required)
    VALUES (signer_id, doc_id, greatest(coalesce((item->>'order')::integer, position), 1), btrim(item->>'name'), nullif(btrim(coalesce(item->>'email', '')), ''), nullif(btrim(coalesce(item->>'phone', '')), ''),
            public.esign_digits(item->>'cpf'), coalesce(nullif(btrim(item->>'role'), ''), 'parte'), rkind, public.esign_sha256(token),
            public.esign_sha256(access_code || ':' || signer_id::text),
            rkind <> 'cc' AND coalesce((item->>'require_selfie')::boolean, true), rkind <> 'cc' AND coalesce((item->>'require_document')::boolean, false),
            rkind <> 'cc' AND coalesce((item->>'allow_attachments')::boolean, false), CASE WHEN rkind = 'cc' THEN 0 ELSE least(greatest(coalesce((item->>'attachments_required')::integer, 0), 0), 10) END);
    signer_ids := signer_ids || signer_id;
    signer_kinds := signer_kinds || rkind;
    out := out || jsonb_build_array(jsonb_build_object('id', signer_id, 'name', btrim(item->>'name'), 'kind', rkind, 'token', token, 'access_code', access_code));
  END LOOP;

  FOR fld IN SELECT * FROM jsonb_array_elements(coalesce(_fields, '[]'::jsonb)) LOOP
    idx := (fld->>'signer_index')::integer;
    IF idx IS NULL OR idx < 1 OR idx > array_length(signer_ids, 1) THEN RAISE EXCEPTION 'Um campo aponta para um destinatário inexistente.'; END IF;
    IF signer_kinds[idx] <> 'signer' THEN RAISE EXCEPTION 'Só destinatários que assinam podem ter campos no documento.'; END IF;
    ftype := fld->>'type';
    IF pages > 0 AND (fld->>'page')::integer > pages THEN RAISE EXCEPTION 'Um campo está em uma página que não existe.'; END IF;
    INSERT INTO public.esign_fields (document_id, signer_id, page, x, y, w, h, type, required, label, options)
    VALUES (doc_id, signer_ids[idx], (fld->>'page')::integer,
            least(greatest((fld->>'x')::numeric, 0), 1), least(greatest((fld->>'y')::numeric, 0), 1),
            least(greatest((fld->>'w')::numeric, 0.01), 1), least(greatest((fld->>'h')::numeric, 0.01), 1),
            ftype, coalesce((fld->>'required')::boolean, true), left(nullif(btrim(coalesce(fld->>'label', '')), ''), 120),
            coalesce(fld->'options', '{}'::jsonb));
  END LOOP;

  PERFORM public.esign_log(doc_id, NULL, 'created', jsonb_build_object('title', btrim(_title), 'signers', jsonb_array_length(_signers), 'fields', jsonb_array_length(coalesce(_fields, '[]'::jsonb)), 'sha256', _sha256));
  RETURN jsonb_build_object('document_id', doc_id, 'verification_code', code, 'signers', out);
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Sessão do signatário: campos, etapa vigente e tipo de participação
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_open(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers; d public.esign_documents; turn boolean; others jsonb; my_fields jsonb;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE token_hash = public.esign_sha256(_token);
  IF NOT FOUND THEN RAISE EXCEPTION 'Link de assinatura inválido ou substituído.'; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = s.document_id;
  turn := s.kind = 'cc' OR NOT d.signing_order OR NOT EXISTS (
    SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.kind IN ('signer', 'viewer') AND o.order_index < s.order_index AND o.status <> 'signed');
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'role', o.role, 'kind', o.kind, 'status', o.status, 'signed_at', o.signed_at) ORDER BY o.order_index), '[]'::jsonb)
    INTO others FROM public.esign_signers o WHERE o.document_id = d.id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'page', f.page, 'x', f.x, 'y', f.y, 'w', f.w, 'h', f.h, 'type', f.type, 'required', f.required, 'label', f.label, 'options', f.options) ORDER BY f.page, f.y, f.x), '[]'::jsonb)
    INTO my_fields FROM public.esign_fields f WHERE f.signer_id = s.id;
  PERFORM public.esign_log(d.id, s.id, 'link_opened', '{}'::jsonb);
  RETURN jsonb_build_object(
    'title', d.title, 'doc_type', d.doc_type, 'message', d.message, 'status', d.status, 'verification_code', d.verification_code,
    'require_rubrica', d.require_rubrica, 'expires_at', d.expires_at, 'original_sha256', d.original_sha256, 'page_count', d.page_count,
    'signing_order', d.signing_order, 'my_turn', turn,
    'expired', (d.expires_at IS NOT NULL AND d.expires_at < now() AND s.status <> 'signed'),
    'signer', jsonb_build_object('name', s.name, 'role', s.role, 'kind', s.kind, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status, 'signed_at', s.signed_at,
      'require_selfie', s.require_selfie, 'require_document', s.require_document, 'email', s.email,
      'allow_attachments', s.allow_attachments, 'attachments_required', s.attachments_required),
    'fields', my_fields, 'signers', others);
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Assinatura com campos e anexos
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_sign(_token text, _cpf text, _code text, _payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  a record; s public.esign_signers; d public.esign_documents; f public.esign_fields;
  sig text := _payload->>'signature_png'; rub text := _payload->>'rubrica_png'; selfie text := _payload->>'selfie_jpg';
  front text := _payload->>'doc_front'; back text := _payload->>'doc_back'; consent text := left(coalesce(_payload->>'consent_text', ''), 3000);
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

  IF s.kind = 'signer' THEN
    IF (NOT has_fields OR EXISTS (SELECT 1 FROM public.esign_fields x WHERE x.signer_id = s.id AND x.type = 'signature'))
       AND (sig IS NULL OR sig !~ '^data:image/(png|jpeg);base64,' OR length(sig) > 600000) THEN RAISE EXCEPTION 'Adote a sua assinatura.'; END IF;
    IF (d.require_rubrica OR EXISTS (SELECT 1 FROM public.esign_fields x WHERE x.signer_id = s.id AND x.type = 'initials' AND x.required))
       AND (rub IS NULL OR rub !~ '^data:image/(png|jpeg);base64,' OR length(rub) > 300000) THEN RAISE EXCEPTION 'Adote a sua rubrica.'; END IF;
  END IF;
  IF s.require_selfie AND (selfie IS NULL OR selfie !~ '^data:image/(jpeg|png);base64,' OR length(selfie) > 900000) THEN RAISE EXCEPTION 'A selfie é obrigatória para este documento.'; END IF;
  IF s.require_document AND (front IS NULL OR front !~ '^data:image/(jpeg|png);base64,' OR length(front) > 1500000) THEN RAISE EXCEPTION 'Envie a foto do documento de identidade.'; END IF;
  IF back IS NOT NULL AND (back !~ '^data:image/(jpeg|png);base64,' OR length(back) > 1500000) THEN back := NULL; END IF;
  IF length(consent) < 20 THEN RAISE EXCEPTION 'É preciso aceitar os termos da assinatura eletrônica.'; END IF;
  IF geo_data IS NOT NULL AND jsonb_typeof(geo_data) <> 'object' THEN geo_data := NULL; END IF;

  -- Campos do documento: todos os obrigatórios precisam estar preenchidos.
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

  -- Anexos (imagens e PDFs enviados pelo signatário).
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

-- Recusa e verificação passam a considerar quem apenas recebe cópia.
CREATE OR REPLACE FUNCTION public.esign_verify(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents; chain_ok boolean := true; prev text := ''; e record; expected text; total integer := 0;
BEGIN
  SELECT * INTO d FROM public.esign_documents WHERE verification_code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND THEN RETURN NULL; END IF;
  FOR e IN SELECT * FROM public.esign_events WHERE document_id = d.id ORDER BY id LOOP
    total := total + 1;
    expected := public.esign_sha256(prev || '|' || e.document_id::text || '|' || coalesce(e.signer_id::text, '') || '|' || e.event || '|' ||
      to_char(e.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(e.meta::text, '') || '|' || coalesce(e.ip, ''));
    IF e.prev_hash <> prev OR e.hash <> expected THEN chain_ok := false; END IF;
    prev := e.hash;
  END LOOP;
  RETURN jsonb_build_object(
    'title', d.title, 'status', d.status, 'created_at', d.created_at, 'completed_at', d.completed_at, 'verification_code', d.verification_code,
    'original_sha256', d.original_sha256, 'final_sha256', d.final_sha256, 'chain_ok', chain_ok, 'events', total, 'last_hash', prev,
    'signers', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'role', s.role, 'kind', s.kind, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status,
      'signed_at', s.signed_at, 'proof', s.signer_hash) ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = d.id), '[]'::jsonb));
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Funções da equipe: corrigir contato do destinatário e registrar lembrete
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_update_signer_contact(_signer_id uuid, _email text, _phone text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE id = _signer_id;
  IF NOT FOUND OR NOT public.esign_can_see(s.document_id) THEN RAISE EXCEPTION 'Destinatário não encontrado.' USING ERRCODE = '42501'; END IF;
  IF s.status IN ('signed', 'refused') THEN RAISE EXCEPTION 'Este destinatário já concluiu a participação.'; END IF;
  UPDATE public.esign_signers SET email = nullif(btrim(coalesce(_email, '')), ''), phone = nullif(btrim(coalesce(_phone, '')), '') WHERE id = _signer_id;
  PERFORM public.esign_log(s.document_id, s.id, 'contact_updated', '{}'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_log_reminder(_signer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE id = _signer_id;
  IF NOT FOUND OR NOT public.esign_can_see(s.document_id) THEN RAISE EXCEPTION 'Destinatário não encontrado.' USING ERRCODE = '42501'; END IF;
  PERFORM public.esign_log(s.document_id, s.id, 'reminder_sent', '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.esign_create_document(text, text, text, boolean, boolean, timestamptz, text, text, integer, jsonb, jsonb),
  public.esign_update_signer_contact(uuid, text, text), public.esign_log_reminder(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.esign_create_document(text, text, text, boolean, boolean, timestamptz, text, text, integer, jsonb, jsonb),
  public.esign_update_signer_contact(uuid, text, text), public.esign_log_reminder(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.esign_open(text), public.esign_sign(text, text, text, jsonb), public.esign_verify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.esign_open(text), public.esign_sign(text, text, text, jsonb), public.esign_verify(text) TO anon, authenticated;
