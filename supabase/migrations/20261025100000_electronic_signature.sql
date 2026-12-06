-- Assinatura eletrônica de contratos (assinatura eletrônica avançada, Lei 14.063/2020 art. 4º, II,
-- e MP 2.200-2/2001 art. 10 §2º): documento original lacrado por SHA-256, convite individual por
-- link + código de acesso, identificação por CPF, selfie e documento opcionais, assinatura e rubrica
-- desenhadas, trilha de auditoria encadeada por hash (IP, aparelho, data e hora) e verificação pública.
--
-- Acesso: o gestor vê tudo; os demais usuários só os documentos que criaram. Quem assina não tem
-- login: usa apenas funções (RPC) que validam o link, o CPF e o código de acesso.

CREATE TABLE IF NOT EXISTS public.esign_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_code text NOT NULL UNIQUE,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  doc_type text NOT NULL DEFAULT 'outro',
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'refused', 'cancelled')),
  page_count integer NOT NULL DEFAULT 0,
  original_sha256 text NOT NULL,
  final_sha256 text,
  signing_order boolean NOT NULL DEFAULT false,
  require_rubrica boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text
);

-- Arquivos em base64 (original e versão final assinada). Ficam fora da tabela principal para
-- que as listagens não carreguem os PDFs.
CREATE TABLE IF NOT EXISTS public.esign_files (
  document_id uuid NOT NULL REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('original', 'final')),
  data_base64 text NOT NULL,
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, kind)
);

CREATE TABLE IF NOT EXISTS public.esign_signers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  order_index integer NOT NULL DEFAULT 1,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  email text,
  phone text,
  cpf text NOT NULL,
  role text NOT NULL DEFAULT 'parte',
  token_hash text NOT NULL UNIQUE,
  access_code_hash text NOT NULL,
  require_selfie boolean NOT NULL DEFAULT true,
  require_document boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'viewed', 'signed', 'refused')),
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  viewed_at timestamptz,
  signed_at timestamptz,
  refused_at timestamptz,
  refuse_reason text,
  ip text,
  user_agent text,
  geo jsonb,
  signature_png text,
  rubrica_png text,
  selfie_jpg text,
  doc_front text,
  doc_back text,
  consent_text text,
  signer_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_signers_document_idx ON public.esign_signers (document_id, order_index);

CREATE TABLE IF NOT EXISTS public.esign_events (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  signer_id uuid REFERENCES public.esign_signers(id) ON DELETE SET NULL,
  event text NOT NULL,
  ip text,
  user_agent text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  prev_hash text NOT NULL DEFAULT '',
  hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_events_document_idx ON public.esign_events (document_id, id);
CREATE INDEX IF NOT EXISTS esign_documents_created_by_idx ON public.esign_documents (created_by, created_at DESC);

ALTER TABLE public.esign_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esign_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esign_signers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esign_events ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------------------------
-- Utilitários
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_sha256(_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$ SELECT encode(extensions.digest(convert_to(coalesce(_value, ''), 'utf8'), 'sha256'), 'hex'); $function$;

CREATE OR REPLACE FUNCTION public.esign_digits(_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$ SELECT regexp_replace(coalesce(_value, ''), '\D', '', 'g'); $function$;

CREATE OR REPLACE FUNCTION public.esign_valid_cpf(_value text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $function$
DECLARE d text := regexp_replace(coalesce(_value, ''), '\D', '', 'g'); s integer; i integer; r integer;
BEGIN
  IF length(d) <> 11 OR d ~ '^(\d)\1{10}$' THEN RETURN false; END IF;
  s := 0; FOR i IN 1..9 LOOP s := s + substr(d, i, 1)::integer * (11 - i); END LOOP;
  r := (s * 10) % 11; IF r = 10 THEN r := 0; END IF;
  IF r <> substr(d, 10, 1)::integer THEN RETURN false; END IF;
  s := 0; FOR i IN 1..10 LOOP s := s + substr(d, i, 1)::integer * (12 - i); END LOOP;
  r := (s * 10) % 11; IF r = 10 THEN r := 0; END IF;
  RETURN r = substr(d, 11, 1)::integer;
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_mask_cpf(_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN length(public.esign_digits(_value)) = 11
    THEN '***.' || substr(public.esign_digits(_value), 4, 3) || '.' || substr(public.esign_digits(_value), 7, 3) || '-**'
    ELSE '***' END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_client_ip()
RETURNS text LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE headers json; forwarded text;
BEGIN
  BEGIN
    headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN headers := NULL;
  END;
  IF headers IS NULL THEN RETURN NULL; END IF;
  forwarded := coalesce(headers->>'x-forwarded-for', headers->>'cf-connecting-ip', headers->>'x-real-ip');
  RETURN nullif(btrim(split_part(coalesce(forwarded, ''), ',', 1)), '');
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_client_agent()
RETURNS text LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE headers json;
BEGIN
  BEGIN
    headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN headers := NULL;
  END;
  RETURN left(headers->>'user-agent', 300);
END;
$function$;

-- Trilha de auditoria encadeada: cada evento carrega o hash do anterior; qualquer alteração quebra a cadeia.
CREATE OR REPLACE FUNCTION public.esign_events_chain()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.document_id::text, 0));
  SELECT e.hash INTO prev FROM public.esign_events e WHERE e.document_id = NEW.document_id ORDER BY e.id DESC LIMIT 1;
  NEW.prev_hash := coalesce(prev, '');
  NEW.created_at := coalesce(NEW.created_at, now());
  NEW.hash := public.esign_sha256(
    NEW.prev_hash || '|' || NEW.document_id::text || '|' || coalesce(NEW.signer_id::text, '') || '|' || NEW.event || '|' ||
    to_char(NEW.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(NEW.meta::text, '') || '|' || coalesce(NEW.ip, ''));
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS esign_events_chain_trg ON public.esign_events;
CREATE TRIGGER esign_events_chain_trg BEFORE INSERT ON public.esign_events FOR EACH ROW EXECUTE FUNCTION public.esign_events_chain();

CREATE OR REPLACE FUNCTION public.esign_events_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$ BEGIN RAISE EXCEPTION 'A trilha de auditoria não pode ser alterada.'; END; $function$;
DROP TRIGGER IF EXISTS esign_events_immutable_trg ON public.esign_events;
CREATE TRIGGER esign_events_immutable_trg BEFORE UPDATE ON public.esign_events FOR EACH ROW EXECUTE FUNCTION public.esign_events_immutable();

CREATE OR REPLACE FUNCTION public.esign_log(_document_id uuid, _signer_id uuid, _event text, _meta jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  INSERT INTO public.esign_events (document_id, signer_id, event, ip, user_agent, meta)
  VALUES (_document_id, _signer_id, _event, public.esign_client_ip(), public.esign_client_agent(), coalesce(_meta, '{}'::jsonb));
$function$;

-- Quem pode ver o documento: gestor ou o próprio criador (com a página liberada).
CREATE OR REPLACE FUNCTION public.esign_can_see(_document_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT public.eleve_is_gestor() OR EXISTS (
    SELECT 1 FROM public.esign_documents d
    WHERE d.id = _document_id AND d.created_by = (SELECT auth.uid()) AND public.has_page_access('documents', false)
  );
$function$;

CREATE OR REPLACE FUNCTION public.esign_is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL AND (
    public.eleve_is_gestor()
    OR (public.has_page_access('documents', false) AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved')));
$function$;

DROP POLICY IF EXISTS "esign_documents_read" ON public.esign_documents;
CREATE POLICY "esign_documents_read" ON public.esign_documents FOR SELECT TO authenticated USING (public.esign_can_see(id));
DROP POLICY IF EXISTS "esign_files_read" ON public.esign_files;
CREATE POLICY "esign_files_read" ON public.esign_files FOR SELECT TO authenticated USING (public.esign_can_see(document_id));
DROP POLICY IF EXISTS "esign_signers_read" ON public.esign_signers;
CREATE POLICY "esign_signers_read" ON public.esign_signers FOR SELECT TO authenticated USING (public.esign_can_see(document_id));
DROP POLICY IF EXISTS "esign_events_read" ON public.esign_events;
CREATE POLICY "esign_events_read" ON public.esign_events FOR SELECT TO authenticated USING (public.esign_can_see(document_id));

-- ---------------------------------------------------------------------------------------------
-- Funções da equipe (exigem login)
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_create_document(
  _title text, _doc_type text, _message text, _signing_order boolean, _require_rubrica boolean,
  _expires_at timestamptz, _file_base64 text, _sha256 text, _page_count integer, _signers jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  doc_id uuid := gen_random_uuid();
  code text;
  item jsonb;
  position integer := 0;
  token text;
  access_code text;
  bytes bytea;
  signer_id uuid;
  out jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.esign_is_staff() THEN RAISE EXCEPTION 'Você não tem permissão para criar documentos para assinatura.' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_title, ''))) = 0 THEN RAISE EXCEPTION 'Informe o título do documento.'; END IF;
  IF _file_base64 IS NULL OR length(_file_base64) < 100 OR length(_file_base64) > 16000000 THEN RAISE EXCEPTION 'O PDF é inválido ou maior que 12 MB.'; END IF;
  IF _sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Impressão digital do arquivo inválida.'; END IF;
  IF jsonb_typeof(_signers) <> 'array' OR jsonb_array_length(_signers) = 0 THEN RAISE EXCEPTION 'Inclua ao menos um signatário.'; END IF;
  IF jsonb_array_length(_signers) > 20 THEN RAISE EXCEPTION 'No máximo 20 signatários por documento.'; END IF;
  IF _expires_at IS NOT NULL AND _expires_at <= now() THEN RAISE EXCEPTION 'A validade precisa ser uma data futura.'; END IF;

  code := upper(encode(extensions.gen_random_bytes(6), 'hex'));
  code := substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
  INSERT INTO public.esign_documents (id, verification_code, title, doc_type, message, signing_order, require_rubrica, expires_at, original_sha256, page_count, created_by)
  VALUES (doc_id, code, btrim(_title), coalesce(nullif(btrim(_doc_type), ''), 'outro'), nullif(btrim(coalesce(_message, '')), ''), coalesce(_signing_order, false),
          coalesce(_require_rubrica, true), _expires_at, _sha256, greatest(coalesce(_page_count, 0), 0), (SELECT auth.uid()));
  INSERT INTO public.esign_files (document_id, kind, data_base64, sha256) VALUES (doc_id, 'original', _file_base64, _sha256);

  FOR item IN SELECT * FROM jsonb_array_elements(_signers) LOOP
    position := position + 1;
    IF length(btrim(coalesce(item->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Informe o nome de todos os signatários.'; END IF;
    IF NOT public.esign_valid_cpf(item->>'cpf') THEN RAISE EXCEPTION 'CPF inválido para %.', item->>'name'; END IF;
    token := encode(extensions.gen_random_bytes(24), 'hex');
    bytes := extensions.gen_random_bytes(4);
    access_code := lpad(((get_byte(bytes, 0) * 16777216::bigint + get_byte(bytes, 1) * 65536 + get_byte(bytes, 2) * 256 + get_byte(bytes, 3)) % 1000000)::text, 6, '0');
    signer_id := gen_random_uuid();
    INSERT INTO public.esign_signers (id, document_id, order_index, name, email, phone, cpf, role, token_hash, access_code_hash, require_selfie, require_document)
    VALUES (signer_id, doc_id, position, btrim(item->>'name'), nullif(btrim(coalesce(item->>'email', '')), ''), nullif(btrim(coalesce(item->>'phone', '')), ''),
            public.esign_digits(item->>'cpf'), coalesce(nullif(btrim(item->>'role'), ''), 'parte'), public.esign_sha256(token),
            public.esign_sha256(access_code || ':' || signer_id::text), coalesce((item->>'require_selfie')::boolean, true), coalesce((item->>'require_document')::boolean, false));
    out := out || jsonb_build_array(jsonb_build_object('id', signer_id, 'name', btrim(item->>'name'), 'token', token, 'access_code', access_code));
  END LOOP;

  PERFORM public.esign_log(doc_id, NULL, 'created', jsonb_build_object('title', btrim(_title), 'signers', jsonb_array_length(_signers), 'sha256', _sha256));
  RETURN jsonb_build_object('document_id', doc_id, 'verification_code', code, 'signers', out);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_reissue_signer(_signer_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers; token text; access_code text; bytes bytea;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE id = _signer_id;
  IF NOT FOUND OR NOT public.esign_can_see(s.document_id) THEN RAISE EXCEPTION 'Signatário não encontrado.' USING ERRCODE = '42501'; END IF;
  IF s.status IN ('signed', 'refused') THEN RAISE EXCEPTION 'Este signatário já concluiu a participação.'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = s.document_id AND d.status IN ('completed', 'cancelled', 'refused')) THEN RAISE EXCEPTION 'O documento não está mais aberto para assinatura.'; END IF;
  token := encode(extensions.gen_random_bytes(24), 'hex');
  bytes := extensions.gen_random_bytes(4);
  access_code := lpad(((get_byte(bytes, 0) * 16777216::bigint + get_byte(bytes, 1) * 65536 + get_byte(bytes, 2) * 256 + get_byte(bytes, 3)) % 1000000)::text, 6, '0');
  UPDATE public.esign_signers SET token_hash = public.esign_sha256(token), access_code_hash = public.esign_sha256(access_code || ':' || id::text),
    failed_attempts = 0, locked_until = NULL WHERE id = _signer_id;
  PERFORM public.esign_log(s.document_id, s.id, 'reissued', '{}'::jsonb);
  RETURN jsonb_build_object('id', s.id, 'token', token, 'access_code', access_code);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_cancel_document(_document_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = '42501'; END IF;
  UPDATE public.esign_documents SET status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(btrim(coalesce(_reason, '')), '')
  WHERE id = _document_id AND status IN ('pending', 'in_progress');
  IF NOT FOUND THEN RAISE EXCEPTION 'Só é possível cancelar documentos ainda em andamento.'; END IF;
  PERFORM public.esign_log(_document_id, NULL, 'cancelled', jsonb_build_object('reason', nullif(btrim(coalesce(_reason, '')), '')));
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_store_final(_document_id uuid, _file_base64 text, _sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = '42501'; END IF;
  IF _sha256 !~ '^[0-9a-f]{64}$' OR _file_base64 IS NULL OR length(_file_base64) > 24000000 THEN RAISE EXCEPTION 'Arquivo final inválido.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.esign_documents WHERE id = _document_id AND status = 'completed') THEN RAISE EXCEPTION 'O documento ainda não foi assinado por todos.'; END IF;
  INSERT INTO public.esign_files (document_id, kind, data_base64, sha256) VALUES (_document_id, 'final', _file_base64, _sha256)
  ON CONFLICT (document_id, kind) DO UPDATE SET data_base64 = EXCLUDED.data_base64, sha256 = EXCLUDED.sha256, created_at = now();
  UPDATE public.esign_documents SET final_sha256 = _sha256 WHERE id = _document_id;
  PERFORM public.esign_log(_document_id, NULL, 'final_generated', jsonb_build_object('sha256', _sha256));
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Funções do signatário (sem login: link + CPF + código de acesso)
-- ---------------------------------------------------------------------------------------------
-- Falhas de identidade devolvem {ok:false,error} em vez de abortar a chamada: assim a contagem de
-- tentativas e o registro do evento permanecem gravados (uma exceção desfaria a transação).
CREATE OR REPLACE FUNCTION public.esign_authenticate(_token text, _cpf text, _code text, OUT _signer public.esign_signers, OUT _error text)
RETURNS record LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers; d public.esign_documents; ok boolean;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE token_hash = public.esign_sha256(_token);
  IF NOT FOUND THEN _error := 'Link de assinatura inválido ou substituído.'; RETURN; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = s.document_id;
  IF d.status = 'cancelled' THEN _error := 'Este documento foi cancelado pelo remetente.'; RETURN; END IF;
  IF d.status = 'refused' THEN _error := 'Este documento foi recusado por um dos signatários.'; RETURN; END IF;
  IF d.expires_at IS NOT NULL AND d.expires_at < now() AND s.status <> 'signed' THEN _error := 'O prazo para assinar este documento terminou.'; RETURN; END IF;
  IF s.locked_until IS NOT NULL AND s.locked_until > now() THEN _error := 'Muitas tentativas incorretas. Tente novamente em alguns minutos.'; RETURN; END IF;
  ok := public.esign_digits(_cpf) = s.cpf AND public.esign_sha256(btrim(coalesce(_code, '')) || ':' || s.id::text) = s.access_code_hash;
  IF NOT ok THEN
    UPDATE public.esign_signers
      SET locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END,
          failed_attempts = CASE WHEN failed_attempts + 1 >= 5 THEN 0 ELSE failed_attempts + 1 END
    WHERE id = s.id;
    PERFORM public.esign_log(s.document_id, s.id, 'identity_failed', '{}'::jsonb);
    _error := 'CPF ou código de acesso incorretos.';
    RETURN;
  END IF;
  IF s.failed_attempts > 0 THEN UPDATE public.esign_signers SET failed_attempts = 0 WHERE id = s.id; END IF;
  _signer := s;
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_open(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.esign_signers; d public.esign_documents; turn boolean; others jsonb;
BEGIN
  SELECT * INTO s FROM public.esign_signers WHERE token_hash = public.esign_sha256(_token);
  IF NOT FOUND THEN RAISE EXCEPTION 'Link de assinatura inválido ou substituído.'; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = s.document_id;
  turn := NOT d.signing_order OR NOT EXISTS (SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.order_index < s.order_index AND o.status <> 'signed');
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'role', o.role, 'status', o.status, 'signed_at', o.signed_at) ORDER BY o.order_index), '[]'::jsonb)
    INTO others FROM public.esign_signers o WHERE o.document_id = d.id;
  PERFORM public.esign_log(d.id, s.id, 'link_opened', '{}'::jsonb);
  RETURN jsonb_build_object(
    'title', d.title, 'doc_type', d.doc_type, 'message', d.message, 'status', d.status, 'verification_code', d.verification_code,
    'require_rubrica', d.require_rubrica, 'expires_at', d.expires_at, 'original_sha256', d.original_sha256, 'page_count', d.page_count,
    'signing_order', d.signing_order, 'my_turn', turn,
    'expired', (d.expires_at IS NOT NULL AND d.expires_at < now() AND s.status <> 'signed'),
    'signer', jsonb_build_object('name', s.name, 'role', s.role, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status, 'signed_at', s.signed_at,
      'require_selfie', s.require_selfie, 'require_document', s.require_document, 'email', s.email),
    'signers', others);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_unlock(_token text, _cpf text, _code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers; file text;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  SELECT f.data_base64 INTO file FROM public.esign_files f WHERE f.document_id = s.document_id AND f.kind = 'original';
  IF s.status = 'pending' THEN UPDATE public.esign_signers SET status = 'viewed', viewed_at = now() WHERE id = s.id; END IF;
  PERFORM public.esign_log(s.document_id, s.id, 'identity_confirmed', '{}'::jsonb);
  PERFORM public.esign_log(s.document_id, s.id, 'document_viewed', '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'file', file);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_sign(_token text, _cpf text, _code text, _payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  a record; s public.esign_signers; d public.esign_documents;
  sig text := _payload->>'signature_png'; rub text := _payload->>'rubrica_png'; selfie text := _payload->>'selfie_jpg';
  front text := _payload->>'doc_front'; back text := _payload->>'doc_back'; consent text := left(coalesce(_payload->>'consent_text', ''), 3000);
  geo_data jsonb := _payload->'geo'; stamp timestamptz := now(); proof text; finished boolean;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  SELECT * INTO d FROM public.esign_documents WHERE id = s.document_id FOR UPDATE;
  IF s.status = 'signed' THEN RAISE EXCEPTION 'Você já assinou este documento.'; END IF;
  IF d.signing_order AND EXISTS (SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.order_index < s.order_index AND o.status <> 'signed') THEN
    RAISE EXCEPTION 'Ainda não é a sua vez: este documento segue ordem de assinatura.';
  END IF;
  IF sig IS NULL OR sig !~ '^data:image/png;base64,' OR length(sig) > 600000 THEN RAISE EXCEPTION 'Desenhe a sua assinatura.'; END IF;
  IF d.require_rubrica AND (rub IS NULL OR rub !~ '^data:image/png;base64,' OR length(rub) > 300000) THEN RAISE EXCEPTION 'Desenhe a sua rubrica.'; END IF;
  IF s.require_selfie AND (selfie IS NULL OR selfie !~ '^data:image/(jpeg|png);base64,' OR length(selfie) > 900000) THEN RAISE EXCEPTION 'A selfie é obrigatória para este documento.'; END IF;
  IF s.require_document AND (front IS NULL OR front !~ '^data:image/(jpeg|png);base64,' OR length(front) > 1500000) THEN RAISE EXCEPTION 'Envie a foto do documento de identidade.'; END IF;
  IF back IS NOT NULL AND (back !~ '^data:image/(jpeg|png);base64,' OR length(back) > 1500000) THEN back := NULL; END IF;
  IF length(consent) < 20 THEN RAISE EXCEPTION 'É preciso aceitar os termos da assinatura eletrônica.'; END IF;
  IF geo_data IS NOT NULL AND jsonb_typeof(geo_data) <> 'object' THEN geo_data := NULL; END IF;

  proof := public.esign_sha256(d.original_sha256 || '|' || s.id::text || '|' || s.cpf || '|' || public.esign_sha256(sig) || '|' ||
                               public.esign_sha256(coalesce(selfie, '')) || '|' || to_char(stamp AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US'));
  UPDATE public.esign_signers SET status = 'signed', signed_at = stamp, signature_png = sig, rubrica_png = CASE WHEN d.require_rubrica THEN rub ELSE NULL END,
    selfie_jpg = selfie, doc_front = front, doc_back = back, consent_text = consent, geo = geo_data, ip = public.esign_client_ip(),
    user_agent = public.esign_client_agent(), signer_hash = proof WHERE id = s.id;
  PERFORM public.esign_log(d.id, s.id, 'signed', jsonb_build_object('proof', proof, 'geo', geo_data IS NOT NULL, 'selfie', selfie IS NOT NULL, 'document_photo', front IS NOT NULL));

  finished := NOT EXISTS (SELECT 1 FROM public.esign_signers o WHERE o.document_id = d.id AND o.status <> 'signed');
  IF finished THEN
    UPDATE public.esign_documents SET status = 'completed', completed_at = stamp WHERE id = d.id;
    PERFORM public.esign_log(d.id, NULL, 'completed', '{}'::jsonb);
  ELSE
    UPDATE public.esign_documents SET status = 'in_progress' WHERE id = d.id AND status = 'pending';
  END IF;
  RETURN jsonb_build_object('ok', true, 'completed', finished, 'proof', proof, 'signed_at', stamp);
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_refuse(_token text, _cpf text, _code text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  IF s.status = 'signed' THEN RAISE EXCEPTION 'Você já assinou este documento.'; END IF;
  UPDATE public.esign_signers SET status = 'refused', refused_at = now(), refuse_reason = left(nullif(btrim(coalesce(_reason, '')), ''), 500) WHERE id = s.id;
  UPDATE public.esign_documents SET status = 'refused' WHERE id = s.document_id AND status IN ('pending', 'in_progress');
  PERFORM public.esign_log(s.document_id, s.id, 'refused', jsonb_build_object('reason', left(nullif(btrim(coalesce(_reason, '')), ''), 500)));
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- Cópia final para o signatário (depois que todos assinaram e a equipe gerou o PDF lacrado).
CREATE OR REPLACE FUNCTION public.esign_get_final(_token text, _cpf text, _code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE a record; s public.esign_signers; file text; sum text;
BEGIN
  SELECT * INTO a FROM public.esign_authenticate(_token, _cpf, _code);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', a._error); END IF;
  s := a._signer;
  SELECT f.data_base64, f.sha256 INTO file, sum FROM public.esign_files f WHERE f.document_id = s.document_id AND f.kind = 'final';
  IF file IS NULL THEN RETURN jsonb_build_object('ok', true, 'file', NULL); END IF;
  PERFORM public.esign_log(s.document_id, s.id, 'final_downloaded', '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'file', file, 'sha256', sum);
END;
$function$;

-- Verificação pública por código: mostra quem assinou e quando, sem expor CPF completo nem imagens.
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
    'signers', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'role', s.role, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status,
      'signed_at', s.signed_at, 'proof', s.signer_hash) ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = d.id), '[]'::jsonb));
END;
$function$;

-- Permissões das funções
REVOKE ALL ON FUNCTION public.esign_sha256(text), public.esign_digits(text), public.esign_valid_cpf(text), public.esign_mask_cpf(text),
  public.esign_client_ip(), public.esign_client_agent(), public.esign_log(uuid, uuid, text, jsonb), public.esign_can_see(uuid), public.esign_is_staff(),
  public.esign_authenticate(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.esign_can_see(uuid), public.esign_is_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.esign_create_document(text, text, text, boolean, boolean, timestamptz, text, text, integer, jsonb),
  public.esign_reissue_signer(uuid), public.esign_cancel_document(uuid, text), public.esign_store_final(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.esign_create_document(text, text, text, boolean, boolean, timestamptz, text, text, integer, jsonb),
  public.esign_reissue_signer(uuid), public.esign_cancel_document(uuid, text), public.esign_store_final(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.esign_open(text), public.esign_unlock(text, text, text), public.esign_sign(text, text, text, jsonb),
  public.esign_refuse(text, text, text, text), public.esign_get_final(text, text, text), public.esign_verify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.esign_open(text), public.esign_unlock(text, text, text), public.esign_sign(text, text, text, jsonb),
  public.esign_refuse(text, text, text, text), public.esign_get_final(text, text, text), public.esign_verify(text) TO anon, authenticated;
