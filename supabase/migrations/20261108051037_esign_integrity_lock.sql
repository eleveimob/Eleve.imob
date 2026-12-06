-- Assinatura eletrônica: travamento do documento concluído, verificação pública por hash, nível honesto da
-- assinatura, prorrogação de prazo e lista de documentos que precisam de atenção.
-- Aditiva e idempotente: não altera nem apaga nenhum dado existente.

-- ---------------------------------------------------------------------------------------------
-- 1) PDF final: gravado uma única vez, com SHA-256 recalculado no servidor
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_store_final(_document_id uuid, _file_base64 text, _sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE raw bytea; real_sha text; inserted integer;
BEGIN
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = '42501'; END IF;
  IF _sha256 !~ '^[0-9a-f]{64}$' OR _file_base64 IS NULL OR length(_file_base64) < 100 OR length(_file_base64) > 48000000 THEN RAISE EXCEPTION 'Arquivo final inválido.'; END IF;
  PERFORM 1 FROM public.esign_documents WHERE id = _document_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.esign_documents WHERE id = _document_id AND status = 'completed') THEN RAISE EXCEPTION 'O documento ainda não foi assinado por todos.'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_files WHERE document_id = _document_id AND kind = 'final') THEN RAISE EXCEPTION 'O PDF final já foi gerado e está travado: não pode ser substituído.'; END IF;
  raw := decode(_file_base64, 'base64');
  IF convert_from(substring(raw from 1 for 5), 'LATIN1') <> '%PDF-' THEN RAISE EXCEPTION 'O arquivo final não é um PDF.'; END IF;
  real_sha := encode(extensions.digest(raw, 'sha256'), 'hex');
  IF real_sha <> _sha256 THEN RAISE EXCEPTION 'A impressão digital informada não confere com o arquivo.'; END IF;
  INSERT INTO public.esign_files (document_id, kind, data_base64, sha256) VALUES (_document_id, 'final', _file_base64, real_sha) ON CONFLICT (document_id, kind) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN RAISE EXCEPTION 'O PDF final já foi gerado e está travado: não pode ser substituído.'; END IF;
  UPDATE public.esign_documents SET final_sha256 = real_sha WHERE id = _document_id;
  PERFORM public.esign_log(_document_id, NULL, 'final_generated', jsonb_build_object('sha256', real_sha));
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 2) Travas no banco (mesmo para quem tiver acesso direto às tabelas)
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_guard_documents()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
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
       OR (OLD.final_sha256 IS NOT NULL AND NEW.final_sha256 IS DISTINCT FROM OLD.final_sha256) THEN
      RAISE EXCEPTION 'Documento concluído está travado e não pode ser alterado.';
    END IF;
  ELSIF OLD.status IN ('cancelled', 'refused') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.expires_at IS DISTINCT FROM OLD.expires_at) THEN
    RAISE EXCEPTION 'Documento encerrado não pode ser reaberto.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_documents_trg ON public.esign_documents;
CREATE TRIGGER esign_guard_documents_trg BEFORE UPDATE OR DELETE ON public.esign_documents FOR EACH ROW EXECUTE FUNCTION public.esign_guard_documents();

CREATE OR REPLACE FUNCTION public.esign_guard_files()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Arquivos do documento são imutáveis: o original e o final não podem ser substituídos.'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id AND d.status = 'completed') THEN
    RAISE EXCEPTION 'Arquivos de documento concluído não podem ser apagados.';
  END IF;
  RETURN OLD;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_files_trg ON public.esign_files;
CREATE TRIGGER esign_guard_files_trg BEFORE UPDATE OR DELETE ON public.esign_files FOR EACH ROW EXECUTE FUNCTION public.esign_guard_files();

CREATE OR REPLACE FUNCTION public.esign_guard_signers()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE locked boolean; mutable text[] := ARRAY['status', 'viewed_at', 'failed_attempts', 'locked_until', 'token_hash', 'access_code_hash', 'email', 'phone'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id AND d.status = 'completed') THEN RAISE EXCEPTION 'Signatários de documento concluído não podem ser apagados.'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'signed' AND (NEW.signature_png IS DISTINCT FROM OLD.signature_png OR NEW.rubrica_png IS DISTINCT FROM OLD.rubrica_png
     OR NEW.selfie_jpg IS DISTINCT FROM OLD.selfie_jpg OR NEW.signer_hash IS DISTINCT FROM OLD.signer_hash OR NEW.signed_at IS DISTINCT FROM OLD.signed_at
     OR NEW.cpf IS DISTINCT FROM OLD.cpf OR NEW.name IS DISTINCT FROM OLD.name OR NEW.ip IS DISTINCT FROM OLD.ip OR NEW.consent_text IS DISTINCT FROM OLD.consent_text) THEN
    RAISE EXCEPTION 'A assinatura já registrada não pode ser alterada.';
  END IF;
  SELECT d.status = 'completed' INTO locked FROM public.esign_documents d WHERE d.id = OLD.document_id;
  IF coalesce(locked, false) THEN
    IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'pending' AND NEW.status = 'viewed')) THEN
      RAISE EXCEPTION 'Documento concluído está travado: os dados dos signatários não podem ser alterados.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_signers_trg ON public.esign_signers;
CREATE TRIGGER esign_guard_signers_trg BEFORE UPDATE OR DELETE ON public.esign_signers FOR EACH ROW EXECUTE FUNCTION public.esign_guard_signers();

CREATE OR REPLACE FUNCTION public.esign_guard_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id AND d.status = 'completed') THEN RAISE EXCEPTION 'Campos de documento concluído não podem ser apagados.'; END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'value' - 'filled_at') IS DISTINCT FROM (to_jsonb(OLD) - 'value' - 'filled_at') THEN RAISE EXCEPTION 'Os campos do documento não podem ser movidos depois de criados.'; END IF;
  IF OLD.filled_at IS NOT NULL AND (NEW.value IS DISTINCT FROM OLD.value OR NEW.filled_at IS DISTINCT FROM OLD.filled_at) THEN RAISE EXCEPTION 'Campo já preenchido não pode ser alterado.'; END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_fields_trg ON public.esign_fields;
CREATE TRIGGER esign_guard_fields_trg BEFORE UPDATE OR DELETE ON public.esign_fields FOR EACH ROW EXECUTE FUNCTION public.esign_guard_fields();

CREATE OR REPLACE FUNCTION public.esign_guard_attachments()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Anexos enviados são imutáveis.'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id AND d.status = 'completed') THEN RAISE EXCEPTION 'Anexos de documento concluído não podem ser apagados.'; END IF;
  RETURN OLD;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_attachments_trg ON public.esign_attachments;
CREATE TRIGGER esign_guard_attachments_trg BEFORE UPDATE OR DELETE ON public.esign_attachments FOR EACH ROW EXECUTE FUNCTION public.esign_guard_attachments();

CREATE OR REPLACE FUNCTION public.esign_guard_events_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.esign_documents d WHERE d.id = OLD.document_id) THEN RAISE EXCEPTION 'A trilha de auditoria não pode ser apagada.'; END IF;
  RETURN OLD;
END;
$function$;
DROP TRIGGER IF EXISTS esign_guard_events_delete_trg ON public.esign_events;
CREATE TRIGGER esign_guard_events_delete_trg BEFORE DELETE ON public.esign_events FOR EACH ROW EXECUTE FUNCTION public.esign_guard_events_delete();

REVOKE ALL ON FUNCTION public.esign_guard_documents(), public.esign_guard_files(), public.esign_guard_signers(), public.esign_guard_fields(),
  public.esign_guard_attachments(), public.esign_guard_events_delete() FROM PUBLIC, anon, authenticated;

-- Excluir: documento concluído não sai mais (a prova fica guardada); os demais seguem como antes.
CREATE OR REPLACE FUNCTION public.esign_delete_document(_document_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Faça login para continuar.' USING ERRCODE = '42501'; END IF;
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Você não pode excluir este documento.' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_documents WHERE id = _document_id AND status = 'completed') THEN
    RAISE EXCEPTION 'Documento concluído não pode ser excluído: a prova da assinatura fica guardada.';
  END IF;
  DELETE FROM public.esign_documents WHERE id = _document_id;
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 3) Nível da assinatura (Lei 14.063/2020): avançada só com selfie ou documento de todos que assinam; nunca qualificada
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_signature_level(_document_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = _document_id AND s.kind = 'signer' AND s.status = 'signed') THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = _document_id AND s.kind = 'signer' AND s.status = 'signed' AND s.selfie_jpg IS NULL AND s.doc_front IS NULL) THEN 'simple'
    ELSE 'advanced' END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_verify(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents; chain_ok boolean := true; prev text := ''; e record; expected text; total integer := 0; last_at timestamptz;
BEGIN
  SELECT * INTO d FROM public.esign_documents WHERE verification_code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND THEN RETURN NULL; END IF;
  FOR e IN SELECT * FROM public.esign_events WHERE document_id = d.id ORDER BY id LOOP
    total := total + 1;
    expected := public.esign_sha256(prev || '|' || e.document_id::text || '|' || coalesce(e.signer_id::text, '') || '|' || e.event || '|' ||
      to_char(e.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(e.meta::text, '') || '|' || coalesce(e.ip, ''));
    IF e.prev_hash <> prev OR e.hash <> expected THEN chain_ok := false; END IF;
    prev := e.hash;
    last_at := e.created_at;
  END LOOP;
  RETURN jsonb_build_object(
    'title', d.title, 'status', d.status, 'created_at', d.created_at, 'completed_at', d.completed_at, 'verification_code', d.verification_code,
    'original_sha256', d.original_sha256, 'final_sha256', d.final_sha256, 'chain_ok', chain_ok, 'events', total, 'last_hash', prev,
    'page_count', d.page_count, 'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'role', s.role, 'kind', s.kind, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status,
      'signed_at', s.signed_at, 'proof', s.signer_hash, 'selfie', s.selfie_jpg IS NOT NULL, 'document_photo', s.doc_front IS NOT NULL, 'geo', s.geo IS NOT NULL)
      ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = d.id), '[]'::jsonb));
END;
$function$;

-- Verificação por hash do PDF, sem código e sem login: devolve só o necessário (nenhum nome, CPF ou imagem).
CREATE OR REPLACE FUNCTION public.esign_verify_hash(_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE h text := lower(btrim(coalesce(_sha256, ''))); d public.esign_documents; which text;
BEGIN
  IF h !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE final_sha256 = h LIMIT 1;
  IF FOUND THEN which := 'final'; ELSE
    SELECT * INTO d FROM public.esign_documents WHERE original_sha256 = h ORDER BY created_at LIMIT 1;
    IF FOUND THEN which := 'original'; END IF;
  END IF;
  IF which IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'match', which, 'verification_code', d.verification_code, 'title', d.title, 'status', d.status, 'completed_at', d.completed_at,
    'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers_signed', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.status = 'signed'),
    'signers_total', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.kind <> 'cc'));
END;
$function$;

-- Identificação do signatário passa a registrar o método usado na trilha.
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
  PERFORM public.esign_log(s.document_id, s.id, 'identity_confirmed', jsonb_build_object('method', 'link_individual+cpf+codigo_de_acesso'));
  PERFORM public.esign_log(s.document_id, s.id, 'document_viewed', jsonb_build_object('sha256', (SELECT d.original_sha256 FROM public.esign_documents d WHERE d.id = s.document_id)));
  RETURN jsonb_build_object('ok', true, 'file', file);
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 4) Prazo e atenção (equipe)
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_extend_deadline(_document_id uuid, _expires_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents;
BEGIN
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = '42501'; END IF;
  IF _expires_at IS NULL OR _expires_at <= now() THEN RAISE EXCEPTION 'A nova validade precisa ser uma data futura.'; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE id = _document_id FOR UPDATE;
  IF d.status NOT IN ('pending', 'in_progress') THEN RAISE EXCEPTION 'Só é possível prorrogar documentos ainda em andamento.'; END IF;
  UPDATE public.esign_documents SET expires_at = _expires_at WHERE id = _document_id;
  PERFORM public.esign_log(_document_id, NULL, 'deadline_extended', jsonb_build_object('from', d.expires_at, 'to', _expires_at));
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_attention_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.esign_is_staff() THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(r ORDER BY r.rank, r.title) FROM (
      SELECT d.id, d.title, d.verification_code, d.expires_at,
        CASE WHEN d.expires_at < now() THEN 'expired' WHEN d.expires_at < now() + interval '2 days' THEN 'expiring' ELSE 'stalled' END AS reason,
        CASE WHEN d.expires_at < now() THEN 0 WHEN d.expires_at < now() + interval '2 days' THEN 1 ELSE 2 END AS rank,
        (SELECT max(e.created_at) FROM public.esign_events e WHERE e.document_id = d.id) AS last_activity,
        (SELECT coalesce(jsonb_agg(s.name ORDER BY s.order_index), '[]'::jsonb) FROM public.esign_signers s WHERE s.document_id = d.id AND s.kind <> 'cc' AND s.status IN ('pending', 'viewed')) AS waiting
      FROM public.esign_documents d
      WHERE d.status IN ('pending', 'in_progress') AND public.esign_can_see(d.id)
        AND (d.expires_at < now() + interval '2 days'
             OR coalesce((SELECT max(e.created_at) FROM public.esign_events e WHERE e.document_id = d.id), d.created_at) < now() - interval '3 days')
    ) r), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.esign_store_final(uuid, text, text), public.esign_delete_document(uuid), public.esign_extend_deadline(uuid, timestamptz),
  public.esign_attention_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.esign_store_final(uuid, text, text), public.esign_delete_document(uuid), public.esign_extend_deadline(uuid, timestamptz),
  public.esign_attention_list() TO authenticated;
DO $g$ BEGIN IF to_regprocedure('public.esign_signature_level(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_signature_level(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
REVOKE ALL ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text), public.esign_unlock(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text), public.esign_unlock(text, text, text) TO anon, authenticated;
