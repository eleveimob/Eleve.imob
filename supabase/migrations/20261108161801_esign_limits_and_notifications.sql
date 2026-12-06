-- Assinatura eletrônica, rodada 2: limites (trilha, consulta pública), hashes de acesso invisíveis à equipe,
-- IP do cliente a partir de cabeçalho que o cliente não forja, e destinatários dos avisos automáticos ao remetente.
-- Aditiva e idempotente: nenhum dado existente é alterado ou apagado.

-- ---------------------------------------------------------------------------------------------
-- 1) IP do cliente: o primeiro valor de X-Forwarded-For pode ser escrito pelo próprio cliente; o cabeçalho do
--    Cloudflare (cf-connecting-ip) é definido pela borda. Ele passa a ter prioridade.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_client_ip()
RETURNS text LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE headers json; picked text;
BEGIN
  BEGIN
    headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN headers := NULL;
  END;
  IF headers IS NULL THEN RETURN NULL; END IF;
  picked := coalesce(headers->>'cf-connecting-ip', headers->>'x-real-ip', split_part(coalesce(headers->>'x-forwarded-for', ''), ',', 1));
  RETURN nullif(btrim(picked), '');
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 2) Limite de consultas erradas à verificação pública (20 erros em 10 minutos por IP)
-- ---------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.esign_verify_misses (
  ip text NOT NULL,
  bucket timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 1,
  PRIMARY KEY (ip, bucket)
);
ALTER TABLE public.esign_verify_misses ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.esign_rate_blocked(_ip text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT _ip IS NOT NULL AND coalesce((SELECT sum(m.hits) FROM public.esign_verify_misses m WHERE m.ip = _ip AND m.bucket >= now() - interval '10 minutes'), 0) >= 20;
$function$;

CREATE OR REPLACE FUNCTION public.esign_rate_miss(_ip text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF _ip IS NULL THEN RETURN; END IF;
  INSERT INTO public.esign_verify_misses (ip, bucket) VALUES (_ip, date_trunc('minute', now()))
  ON CONFLICT (ip, bucket) DO UPDATE SET hits = public.esign_verify_misses.hits + 1;
  DELETE FROM public.esign_verify_misses WHERE bucket < now() - interval '1 day';
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_verify(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents; chain_ok boolean := true; prev text := ''; e record; expected text; total integer := 0; ip text := public.esign_client_ip();
BEGIN
  IF public.esign_rate_blocked(ip) THEN RETURN jsonb_build_object('rate_limited', true); END IF;
  SELECT * INTO d FROM public.esign_documents WHERE verification_code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND THEN PERFORM public.esign_rate_miss(ip); RETURN NULL; END IF;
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
    'page_count', d.page_count, 'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'role', s.role, 'kind', s.kind, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status,
      'signed_at', s.signed_at, 'proof', s.signer_hash, 'selfie', s.selfie_jpg IS NOT NULL, 'document_photo', s.doc_front IS NOT NULL, 'geo', s.geo IS NOT NULL)
      ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = d.id), '[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_verify_hash(_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE h text := lower(btrim(coalesce(_sha256, ''))); d public.esign_documents; which text; ip text := public.esign_client_ip();
BEGIN
  IF h !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  IF public.esign_rate_blocked(ip) THEN RETURN jsonb_build_object('rate_limited', true); END IF;
  SELECT * INTO d FROM public.esign_documents WHERE final_sha256 = h ORDER BY created_at LIMIT 1;
  IF FOUND THEN which := 'final'; ELSE
    SELECT * INTO d FROM public.esign_documents WHERE original_sha256 = h ORDER BY created_at LIMIT 1;
    IF FOUND THEN which := 'original'; END IF;
  END IF;
  IF which IS NULL THEN PERFORM public.esign_rate_miss(ip); RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'match', which, 'verification_code', d.verification_code, 'title', d.title, 'status', d.status, 'completed_at', d.completed_at,
    'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers_signed', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.status = 'signed'),
    'signers_total', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.kind <> 'cc'));
END;
$function$;

-- ---------------------------------------------------------------------------------------------
-- 3) Trilha: abertura do link grava no máximo 1 evento a cada 10 minutos e 30 por signatário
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
  IF NOT EXISTS (SELECT 1 FROM public.esign_events e WHERE e.signer_id = s.id AND e.event = 'link_opened' AND e.created_at > now() - interval '10 minutes')
     AND (SELECT count(*) FROM public.esign_events e WHERE e.signer_id = s.id AND e.event = 'link_opened') < 30 THEN
    PERFORM public.esign_log(d.id, s.id, 'link_opened', '{}'::jsonb);
  END IF;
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
-- 4) A equipe (criador e gestor) deixa de ler token_hash e access_code_hash: o código tem só 10^6 combinações
--    e o hash seria reversível por quem pudesse lê-lo. Novas colunas de esign_signers precisam de GRANT SELECT próprio.
-- ---------------------------------------------------------------------------------------------
REVOKE SELECT ON public.esign_signers FROM authenticated, anon;
GRANT SELECT (id, document_id, order_index, name, email, phone, cpf, role, require_selfie, require_document, status, failed_attempts, locked_until, viewed_at, signed_at,
  refused_at, refuse_reason, ip, user_agent, geo, signature_png, rubrica_png, selfie_jpg, doc_front, doc_back, consent_text, signer_hash, created_at, kind,
  allow_attachments, attachments_required) ON public.esign_signers TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5) Avisos automáticos ao remetente (usados pela função agendada de notificações; só o serviço executa)
--    completed: todos assinaram (2 dias) · refused: alguém recusou (2 dias) · soon: vence em até 2 dias ·
--    expired: venceu nos últimos 3 dias · stalled: sem movimento há 3 dias (repete a cada 3 dias)
--    A coluna bucket entra na chave de deduplicação (push_deliveries.event_key) junto de evento e documento.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_notification_targets()
RETURNS TABLE (event text, document_id uuid, user_id uuid, title text, detail text, bucket text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH d AS (
    SELECT x.id, x.title, x.status, x.expires_at, x.completed_at, x.created_by,
      coalesce((SELECT max(e.created_at) FROM public.esign_events e WHERE e.document_id = x.id), x.created_at) AS last_activity,
      coalesce((SELECT string_agg(s.name, ', ' ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = x.id AND s.kind <> 'cc' AND s.status IN ('pending', 'viewed')), '') AS waiting
    FROM public.esign_documents x
    WHERE EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = x.created_by AND p.approved IS TRUE)
  )
  SELECT 'completed'::text, d.id, d.created_by, d.title, 'Todos assinaram. O PDF final com certificado está pronto.'::text, 'done'::text
    FROM d WHERE d.status = 'completed' AND d.completed_at > now() - interval '2 days'
  UNION ALL
  SELECT 'refused', d.id, d.created_by, d.title,
    coalesce((SELECT s.name FROM public.esign_signers s WHERE s.document_id = d.id AND s.status = 'refused' ORDER BY s.refused_at DESC LIMIT 1), 'Um signatário') || ' recusou assinar.', 'refused'
    FROM d WHERE d.status = 'refused' AND EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = d.id AND s.refused_at > now() - interval '2 days')
  UNION ALL
  SELECT 'soon', d.id, d.created_by, d.title,
    'O prazo vence em ' || to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Aguardando: ' || d.waiting ELSE '' END || '.',
    to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'YYYYMMDD')
    FROM d WHERE d.status IN ('pending', 'in_progress') AND d.expires_at >= now() AND d.expires_at < now() + interval '2 days'
  UNION ALL
  SELECT 'expired', d.id, d.created_by, d.title,
    'O prazo venceu em ' || to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Faltam: ' || d.waiting ELSE '' END || '. Prorrogue ou cancele.',
    to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'YYYYMMDD')
    FROM d WHERE d.status IN ('pending', 'in_progress') AND d.expires_at < now() AND d.expires_at > now() - interval '3 days'
  UNION ALL
  SELECT 'stalled', d.id, d.created_by, d.title,
    'Sem movimento desde ' || to_char(d.last_activity AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Aguardando: ' || d.waiting ELSE '' END || '.',
    floor(extract(epoch FROM now()) / 259200)::bigint::text
    FROM d WHERE d.status IN ('pending', 'in_progress') AND (d.expires_at IS NULL OR d.expires_at >= now() + interval '2 days') AND d.last_activity < now() - interval '3 days';
$function$;

REVOKE ALL ON FUNCTION public.esign_rate_blocked(text), public.esign_rate_miss(text), public.esign_notification_targets(), public.esign_client_ip() FROM PUBLIC, anon, authenticated;
DO $g$ BEGIN IF to_regprocedure('public.esign_notification_targets()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.esign_notification_targets() TO service_role'; END IF; END $g$;
REVOKE ALL ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text), public.esign_open(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text), public.esign_open(text) TO anon, authenticated;
