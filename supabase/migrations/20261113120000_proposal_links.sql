-- Link de proposta: o corretor envia um link; o cliente abre (sem login), informa o código de acesso, preenche, tira a selfie, assina e envia;
-- a proposta chega pronta ao corretor (purchase_proposals + PDF assinado em proposal-files). Decisões: docs/PROPOSTA_LINK.md.
-- Reaproveita do assinador: esign_sha256, esign_digits, esign_valid_cpf, esign_image_ok, esign_rate_blocked/esign_rate_miss (bloqueio por IP).
-- Todo acesso público passa pela Edge Function proposal-link (service_role), que repassa o IP real (cf-connecting-ip): o navegador do cliente
-- NÃO chama as funções internas (anon e authenticated não têm EXECUTE nelas). Idempotente.

CREATE TABLE IF NOT EXISTS public.proposal_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,            -- sha256 do token de 256 bits; o token só existe no link entregue ao corretor
  code_hash text NOT NULL,                    -- sha256(código de 6 dígitos || ':' || id); o código só aparece na criação
  kind text NOT NULL DEFAULT 'purchase' CHECK (kind IN ('purchase', 'rental')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  co_broker_ids uuid[] NOT NULL DEFAULT '{}',
  manager_broker_ids uuid[] NOT NULL DEFAULT '{}',
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  property_code text,
  property_address text,
  asking_value numeric,
  proponent_name text NOT NULL CHECK (char_length(btrim(proponent_name)) BETWEEN 2 AND 160),
  proponent_phone text,
  proponent_cpf text,                          -- só dígitos; quando existe, é exigido na autenticação
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'opened', 'submitted', 'cancelled')),
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  opened_at timestamptz,
  submitted_at timestamptz,
  proposal_id uuid REFERENCES public.purchase_proposals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_links_created_by_idx ON public.proposal_links (created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS proposal_links_broker_idx ON public.proposal_links (broker_id);
CREATE INDEX IF NOT EXISTS proposal_links_lead_idx ON public.proposal_links (lead_id) WHERE lead_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.proposal_link_submissions (
  link_id uuid PRIMARY KEY REFERENCES public.proposal_links(id) ON DELETE CASCADE,
  protocol text NOT NULL UNIQUE,
  form jsonb NOT NULL,
  signature_path text,
  selfie_path text,
  pdf_path text NOT NULL,
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  seal_sha256 text NOT NULL CHECK (seal_sha256 ~ '^[0-9a-f]{64}$'),   -- lacre da 1ª página (a proposta, antes do comprovante)
  signature_kind text,
  auth_method text NOT NULL,
  signature_level text NOT NULL DEFAULT 'simple' CHECK (signature_level IN ('simple', 'advanced')),
  ip text,
  user_agent text,
  submitted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.proposal_link_events (
  id bigserial PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES public.proposal_links(id) ON DELETE CASCADE,
  event text NOT NULL,
  ip text,
  user_agent text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  prev_hash text NOT NULL DEFAULT '',
  hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_link_events_link_idx ON public.proposal_link_events (link_id, id);

-- Trilha encadeada por hash (como a do assinador): cada evento carrega o hash do anterior.
CREATE OR REPLACE FUNCTION public.proposal_link_events_chain()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE prev text; n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.link_id::text, 0));
  SELECT count(*) INTO n FROM public.proposal_link_events e WHERE e.link_id = NEW.link_id;
  IF n >= 200 THEN RAISE EXCEPTION 'Limite de eventos desta proposta atingido.'; END IF;   -- evita inflar a trilha
  SELECT e.hash INTO prev FROM public.proposal_link_events e WHERE e.link_id = NEW.link_id ORDER BY e.id DESC LIMIT 1;
  NEW.prev_hash := coalesce(prev, '');
  NEW.created_at := coalesce(NEW.created_at, now());
  NEW.meta := coalesce(NEW.meta, '{}'::jsonb);
  NEW.hash := public.esign_sha256(NEW.prev_hash || '|' || NEW.link_id::text || '|' || NEW.event || '|' ||
    to_char(NEW.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || NEW.meta::text || '|' || coalesce(NEW.ip, ''));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS proposal_link_events_chain_trg ON public.proposal_link_events;
CREATE TRIGGER proposal_link_events_chain_trg BEFORE INSERT ON public.proposal_link_events FOR EACH ROW EXECUTE FUNCTION public.proposal_link_events_chain();

-- A trilha não se edita nem se apaga (apagar só em cascata, quando a conta ou a proposta some).
CREATE OR REPLACE FUNCTION public.proposal_link_events_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'A trilha de eventos da proposta não pode ser alterada.';
END;
$$;
DROP TRIGGER IF EXISTS proposal_link_events_immutable_trg ON public.proposal_link_events;
CREATE TRIGGER proposal_link_events_immutable_trg BEFORE UPDATE OR DELETE ON public.proposal_link_events FOR EACH ROW EXECUTE FUNCTION public.proposal_link_events_immutable();

-- A submissão grava uma única vez e nunca é substituída.
CREATE OR REPLACE FUNCTION public.proposal_link_submissions_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'A proposta enviada pelo cliente não pode ser alterada.';
END;
$$;
DROP TRIGGER IF EXISTS proposal_link_submissions_immutable_trg ON public.proposal_link_submissions;
CREATE TRIGGER proposal_link_submissions_immutable_trg BEFORE UPDATE OR DELETE ON public.proposal_link_submissions FOR EACH ROW EXECUTE FUNCTION public.proposal_link_submissions_immutable();

ALTER TABLE public.proposal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_link_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_link_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.proposal_links, public.proposal_link_submissions, public.proposal_link_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.proposal_link_events_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.proposal_links, public.proposal_link_submissions, public.proposal_link_events TO authenticated;

-- Quem vê o link e o que veio dele: o corretor que criou, o responsável, os parceiros Fifty, o gerente da equipe (como nas demais propostas) e o Gestor.
-- A secretária e o jurídico enxergam as propostas pela regra geral de staff; o link e a selfie ficam só com quem acompanha o negócio.
CREATE OR REPLACE FUNCTION public.proposal_link_visible(_created_by uuid, _broker_id uuid, _co uuid[], _managers uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.is_admin(), false)
    OR _created_by = (SELECT auth.uid())
    OR (public.has_page_access('proposals', false) AND (
         (_broker_id IS NOT NULL AND _broker_id = public.eleve_approved_broker_id())
      OR (public.eleve_approved_broker_id() IS NOT NULL AND public.eleve_approved_broker_id() = ANY (coalesce(_co, '{}')))
      OR (public.current_broker_id() IS NOT NULL AND public.current_broker_id() = ANY (coalesce(_managers, '{}')))
      OR (public.eleve_is_team_manager('proposals') AND _broker_id = ANY (public.eleve_team_broker_ids()))));
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_visible(uuid, uuid, uuid[], uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_visible(uuid, uuid, uuid[], uuid[]) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_visible(uuid, uuid, uuid[], uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_visible(uuid, uuid, uuid[], uuid[]) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS proposal_links_read ON public.proposal_links;
CREATE POLICY proposal_links_read ON public.proposal_links FOR SELECT TO authenticated
  USING (public.proposal_link_visible(created_by, broker_id, co_broker_ids, manager_broker_ids));
DROP POLICY IF EXISTS proposal_link_submissions_read ON public.proposal_link_submissions;
CREATE POLICY proposal_link_submissions_read ON public.proposal_link_submissions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.proposal_links l WHERE l.id = link_id AND public.proposal_link_visible(l.created_by, l.broker_id, l.co_broker_ids, l.manager_broker_ids)));
DROP POLICY IF EXISTS proposal_link_events_read ON public.proposal_link_events;
CREATE POLICY proposal_link_events_read ON public.proposal_link_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.proposal_links l WHERE l.id = link_id AND public.proposal_link_visible(l.created_by, l.broker_id, l.co_broker_ids, l.manager_broker_ids)));

-- Bucket privado da selfie e da assinatura; caminho <id do link>/<arquivo>. Leitura só de quem vê o link.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('proposal-link-files', 'proposal-link-files', false, 3145728, ARRAY['image/png', 'image/jpeg']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS proposal_link_files_read ON storage.objects;
CREATE POLICY proposal_link_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'proposal-link-files' AND EXISTS (
    SELECT 1 FROM public.proposal_links l
    WHERE l.id::text = (storage.foldername(name))[1] AND public.proposal_link_visible(l.created_by, l.broker_id, l.co_broker_ids, l.manager_broker_ids)));

-- Evento da trilha (uso interno).
CREATE OR REPLACE FUNCTION public.proposal_link_log(_link_id uuid, _event text, _ip text, _agent text, _meta jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.proposal_link_events (link_id, event, ip, user_agent, meta) VALUES (_link_id, _event, left(_ip, 80), left(_agent, 300), coalesce(_meta, '{}'::jsonb));
$$;

-- ------------------------------------------------------------------------------------------------------------------------------
-- Lado do corretor (authenticated)
-- ------------------------------------------------------------------------------------------------------------------------------

-- Cria o link. Devolve o token (para montar a URL) e o código de 6 dígitos UMA ÚNICA VEZ: só os hashes ficam no banco.
CREATE OR REPLACE FUNCTION public.create_proposal_link(
  _kind text, _property_code text, _property_address text, _asking_value numeric,
  _proponent_name text, _proponent_phone text, _proponent_cpf text,
  _co_broker_ids uuid[] DEFAULT NULL, _lead_id uuid DEFAULT NULL, _valid_days integer DEFAULT 15, _broker_id uuid DEFAULT NULL)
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
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND approved IS TRUE AND access_status = 'approved') THEN RAISE EXCEPTION 'Conta não aprovada.' USING ERRCODE = '42501'; END IF;
  IF NOT (admin OR public.has_page_access('proposals', true)) THEN RAISE EXCEPTION 'Você não pode enviar links de proposta.' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('purchase', 'rental') THEN RAISE EXCEPTION 'Tipo de proposta inválido.'; END IF;
  IF char_length(btrim(coalesce(_proponent_name, ''))) < 2 THEN RAISE EXCEPTION 'Informe o nome de quem vai fazer a proposta.'; END IF;
  IF cpf IS NOT NULL AND NOT public.esign_valid_cpf(cpf) THEN RAISE EXCEPTION 'O CPF informado não é válido.'; END IF;
  IF char_length(btrim(coalesce(_property_code, ''))) = 0 AND char_length(btrim(coalesce(_property_address, ''))) < 5 THEN RAISE EXCEPTION 'Informe o imóvel (código ou endereço).'; END IF;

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
                                    proponent_name, proponent_phone, proponent_cpf, expires_at)
  VALUES (link_id, public.esign_sha256(token), public.esign_sha256(code || ':' || link_id::text), _kind, me, broker, co, managers, _lead_id,
          nullif(left(btrim(coalesce(_property_code, '')), 40), ''), nullif(left(btrim(coalesce(_property_address, '')), 300), ''),
          CASE WHEN _asking_value > 0 AND _asking_value < 1e11 THEN _asking_value END,
          left(btrim(_proponent_name), 160), nullif(left(btrim(coalesce(_proponent_phone, '')), 30), ''), cpf, expires);
  PERFORM public.proposal_link_log(link_id, 'created', NULL, NULL, jsonb_build_object('by', me, 'kind', _kind, 'cpf_required', cpf IS NOT NULL));
  RETURN jsonb_build_object('id', link_id, 'token', token, 'code', code, 'expires_at', expires);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_proposal_link(text, text, text, numeric, text, text, text, uuid[], uuid, integer, uuid) TO authenticated'; END IF; END $g$;

-- Quem pode mexer no link já criado: quem criou, o responsável e o Gestor.
CREATE OR REPLACE FUNCTION public.proposal_link_can_manage(_l public.proposal_links)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.is_admin(), false) OR _l.created_by = (SELECT auth.uid())
      OR (_l.broker_id IS NOT NULL AND _l.broker_id = public.eleve_approved_broker_id() AND public.has_page_access('proposals', true));
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_can_manage(public.proposal_links)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_can_manage(public.proposal_links) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_can_manage(public.proposal_links)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_can_manage(public.proposal_links) TO authenticated'; END IF; END $g$;

-- Reenviar / gerar novo código: troca token E código (os antigos deixam de valer) e reabre o prazo de tentativas.
CREATE OR REPLACE FUNCTION public.reissue_proposal_link(_link_id uuid, _valid_days integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  l public.proposal_links;
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  code text := lpad(((get_byte(extensions.gen_random_bytes(4), 0)::bigint * 16777216 + get_byte(extensions.gen_random_bytes(4), 1)::bigint * 65536
                      + get_byte(extensions.gen_random_bytes(4), 2)::bigint * 256 + get_byte(extensions.gen_random_bytes(4), 3)::bigint) % 1000000)::text, 6, '0');
  expires timestamptz;
BEGIN
  SELECT * INTO l FROM public.proposal_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND OR NOT public.proposal_link_can_manage(l) THEN RAISE EXCEPTION 'Link não encontrado.' USING ERRCODE = '42501'; END IF;
  IF l.status IN ('submitted', 'cancelled') THEN RAISE EXCEPTION 'Este link já foi % e não pode ser reenviado.', CASE l.status WHEN 'submitted' THEN 'preenchido' ELSE 'cancelado' END; END IF;
  expires := CASE WHEN _valid_days IS NULL THEN greatest(l.expires_at, now() + interval '1 day') ELSE now() + make_interval(days => greatest(1, least(_valid_days, 60))) END;
  UPDATE public.proposal_links SET token_hash = public.esign_sha256(token), code_hash = public.esign_sha256(code || ':' || l.id::text),
         failed_attempts = 0, locked_until = NULL, expires_at = expires, status = 'pending' WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'reissued', NULL, NULL, jsonb_build_object('by', (SELECT auth.uid())));
  RETURN jsonb_build_object('id', l.id, 'token', token, 'code', code, 'expires_at', expires);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.reissue_proposal_link(uuid, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.reissue_proposal_link(uuid, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.reissue_proposal_link(uuid, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.reissue_proposal_link(uuid, integer) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.cancel_proposal_link(_link_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.proposal_links;
BEGIN
  SELECT * INTO l FROM public.proposal_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND OR NOT public.proposal_link_can_manage(l) THEN RAISE EXCEPTION 'Link não encontrado.' USING ERRCODE = '42501'; END IF;
  IF l.status = 'submitted' THEN RAISE EXCEPTION 'A proposta já foi enviada pelo cliente e não pode ser cancelada.'; END IF;
  IF l.status = 'cancelled' THEN RETURN; END IF;
  UPDATE public.proposal_links SET status = 'cancelled' WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'cancelled', NULL, NULL, jsonb_build_object('by', (SELECT auth.uid())));
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.cancel_proposal_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_proposal_link(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.cancel_proposal_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.cancel_proposal_link(uuid) TO authenticated'; END IF; END $g$;

-- ------------------------------------------------------------------------------------------------------------------------------
-- Lado do cliente (SOMENTE service_role, pela Edge Function proposal-link)
-- ------------------------------------------------------------------------------------------------------------------------------

-- Estado do link, sem autenticar: devolve só o necessário para a tela certa (nada do imóvel, do corretor ou do cliente).
CREATE OR REPLACE FUNCTION public.proposal_link_peek(_token text, _ip text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.proposal_links;
BEGIN
  IF public.esign_rate_blocked(_ip) THEN RETURN jsonb_build_object('state', 'blocked'); END IF;
  IF coalesce(_token, '') !~ '^[0-9a-f]{64}$' THEN PERFORM public.esign_rate_miss(_ip); RETURN jsonb_build_object('state', 'invalid'); END IF;
  SELECT * INTO l FROM public.proposal_links WHERE token_hash = public.esign_sha256(_token);
  IF NOT FOUND THEN PERFORM public.esign_rate_miss(_ip); RETURN jsonb_build_object('state', 'invalid'); END IF;
  IF l.status = 'cancelled' THEN RETURN jsonb_build_object('state', 'cancelled'); END IF;
  IF l.status = 'submitted' THEN RETURN jsonb_build_object('state', 'submitted'); END IF;
  IF l.expires_at < now() THEN RETURN jsonb_build_object('state', 'expired'); END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN RETURN jsonb_build_object('state', 'locked'); END IF;
  RETURN jsonb_build_object('state', 'ok', 'needs_cpf', l.proponent_cpf IS NOT NULL);
END;
$$;

-- Autentica (token + código + CPF quando exigido). Código errado e CPF errado dão a MESMA mensagem; 5 erros bloqueiam o link por 15 minutos.
CREATE OR REPLACE FUNCTION public.proposal_link_authenticate(_token text, _cpf text, _code text, _ip text, _agent text, OUT _link public.proposal_links, OUT _error text, OUT _method text)
RETURNS record LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.proposal_links; ok boolean;
BEGIN
  IF public.esign_rate_blocked(_ip) THEN _error := 'Muitas tentativas deste endereço. Tente novamente em alguns minutos.'; RETURN; END IF;
  IF coalesce(_token, '') !~ '^[0-9a-f]{64}$' THEN PERFORM public.esign_rate_miss(_ip); _error := 'Não foi possível abrir. Confira o link e o código.'; RETURN; END IF;
  SELECT * INTO l FROM public.proposal_links WHERE token_hash = public.esign_sha256(_token) FOR UPDATE;
  IF NOT FOUND THEN PERFORM public.esign_rate_miss(_ip); _error := 'Não foi possível abrir. Confira o link e o código.'; RETURN; END IF;
  IF l.locked_until IS NOT NULL AND l.locked_until > now() THEN _error := 'Muitas tentativas incorretas. Tente novamente em alguns minutos.'; RETURN; END IF;
  ok := public.esign_sha256(btrim(coalesce(_code, '')) || ':' || l.id::text) = l.code_hash
        AND (l.proponent_cpf IS NULL OR public.esign_digits(_cpf) = l.proponent_cpf);
  IF NOT ok THEN
    UPDATE public.proposal_links SET locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END,
           failed_attempts = CASE WHEN failed_attempts + 1 >= 5 THEN 0 ELSE failed_attempts + 1 END WHERE id = l.id;
    PERFORM public.esign_rate_miss(_ip);
    PERFORM public.proposal_link_log(l.id, 'auth_failed', _ip, _agent, '{}'::jsonb);
    _error := 'Não foi possível abrir. Confira o link e o código.';
    RETURN;
  END IF;
  -- Credenciais certas: agora sim o estado do link pode ser dito.
  IF l.status = 'cancelled' THEN _error := 'Este link foi cancelado pelo corretor.'; RETURN; END IF;
  IF l.status = 'submitted' THEN _error := 'submitted'; _link := l; RETURN; END IF;
  IF l.expires_at < now() THEN _error := 'O prazo deste link terminou. Peça um novo link ao corretor.'; RETURN; END IF;
  IF l.failed_attempts > 0 THEN UPDATE public.proposal_links SET failed_attempts = 0 WHERE id = l.id; END IF;
  _link := l;
  _method := CASE WHEN l.proponent_cpf IS NOT NULL THEN 'codigo_de_acesso+cpf' ELSE 'codigo_de_acesso' END;
END;
$$;

-- Abre o formulário: autentica e devolve só o que o cliente precisa ver (dados do imóvel e do corretor são fixos).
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
    'proponent_name', l.proponent_name, 'proponent_phone', l.proponent_phone, 'proponent_cpf', l.proponent_cpf,
    'broker_name', (SELECT btrim(b.name) FROM public.brokers b WHERE b.id = l.broker_id), 'broker_first_name', broker_first, 'manager_name', manager_name,
    'expires_at', l.expires_at));
END;
$$;

-- Texto validado do formulário: só passam as chaves previstas, com limite de tamanho; dados do imóvel, corretor e gerente NUNCA vêm do cliente.
CREATE OR REPLACE FUNCTION public.proposal_link_clean_form(_form jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  person jsonb; second jsonb; offer jsonb; out jsonb; k text; addr jsonb;
  person_keys text[] := ARRAY['name', 'cpf', 'rg', 'birth_date', 'marital_status', 'nationality', 'profession', 'email', 'phone'];
  addr_keys text[] := ARRAY['street', 'number', 'complement', 'neighborhood', 'city', 'state', 'zip'];
  offer_keys text[] := ARRAY['value_words', 'payment_method', 'financing', 'fgts', 'deadline_days', 'valid_until', 'conditions_text', 'notes'];
  clean_person jsonb := '{}'::jsonb; clean_second jsonb := '{}'::jsonb; clean_offer jsonb := '{}'::jsonb; offered numeric; down numeric;
BEGIN
  IF jsonb_typeof(_form) <> 'object' THEN RAISE EXCEPTION 'Formulário inválido.'; END IF;
  person := coalesce(_form -> 'proponent', '{}'::jsonb); second := coalesce(_form -> 'second', '{}'::jsonb); offer := coalesce(_form -> 'offer', '{}'::jsonb);
  FOREACH k IN ARRAY person_keys LOOP IF person ? k THEN clean_person := clean_person || jsonb_build_object(k, left(btrim(person ->> k), CASE WHEN k = 'email' THEN 160 ELSE 120 END)); END IF; END LOOP;
  addr := coalesce(person -> 'address', '{}'::jsonb);
  clean_person := clean_person || jsonb_build_object('address', (SELECT coalesce(jsonb_object_agg(a, left(btrim(addr ->> a), 160)), '{}'::jsonb) FROM unnest(addr_keys) a WHERE addr ? a));
  FOREACH k IN ARRAY person_keys LOOP IF second ? k THEN clean_second := clean_second || jsonb_build_object(k, left(btrim(second ->> k), 120)); END IF; END LOOP;
  FOREACH k IN ARRAY offer_keys LOOP IF offer ? k THEN clean_offer := clean_offer || jsonb_build_object(k, left(btrim(offer ->> k), CASE WHEN k IN ('conditions_text', 'notes') THEN 3000 ELSE 200 END)); END IF; END LOOP;

  IF char_length(coalesce(clean_person ->> 'name', '')) < 3 THEN RAISE EXCEPTION 'Informe o nome completo do proponente.'; END IF;
  IF NOT public.esign_valid_cpf(clean_person ->> 'cpf') THEN RAISE EXCEPTION 'O CPF do proponente não é válido.'; END IF;
  IF coalesce(clean_person ->> 'email', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Informe um e-mail válido.'; END IF;
  IF char_length(public.esign_digits(clean_person ->> 'phone')) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
  IF coalesce(clean_person -> 'address' ->> 'street', '') = '' OR coalesce(clean_person -> 'address' ->> 'city', '') = '' THEN RAISE EXCEPTION 'Informe o endereço do proponente.'; END IF;
  IF coalesce(clean_second ->> 'cpf', '') <> '' AND NOT public.esign_valid_cpf(clean_second ->> 'cpf') THEN RAISE EXCEPTION 'O CPF do cônjuge ou segundo proponente não é válido.'; END IF;

  BEGIN offered := (offer ->> 'value')::numeric; down := nullif(offer ->> 'down_payment', '')::numeric;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Valor da proposta inválido.'; END;
  IF offered IS NULL OR offered <= 0 OR offered >= 1e11 THEN RAISE EXCEPTION 'Informe o valor da proposta.'; END IF;
  IF down IS NOT NULL AND (down < 0 OR down > offered) THEN RAISE EXCEPTION 'A entrada não pode ser maior que o valor da proposta.'; END IF;
  clean_offer := clean_offer || jsonb_build_object('value', offered) || CASE WHEN down IS NOT NULL THEN jsonb_build_object('down_payment', down) ELSE '{}'::jsonb END;
  IF coalesce(clean_offer ->> 'payment_method', '') = '' THEN RAISE EXCEPTION 'Informe a forma de pagamento.'; END IF;
  IF coalesce(clean_offer ->> 'valid_until', '') <> '' AND (clean_offer ->> 'valid_until') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Data de validade inválida.'; END IF;
  IF coalesce(_form -> 'consent' ->> 'lgpd', '') <> 'true' OR coalesce(_form -> 'consent' ->> 'method', '') <> 'true' THEN RAISE EXCEPTION 'É preciso aceitar o aviso de privacidade e o método de assinatura.'; END IF;

  out := jsonb_build_object('proponent', clean_person, 'second', clean_second, 'offer', clean_offer, 'consent', jsonb_build_object('lgpd', true, 'method', true));
  RETURN out;
END;
$$;

-- Conclui: confere de novo a autenticação, valida o formulário, grava a submissão UMA vez, cria a proposta em Propostas e move o lead para Proposta.
CREATE OR REPLACE FUNCTION public.proposal_link_finish(
  _token text, _cpf text, _code text, _form jsonb, _protocol text, _signature_path text, _selfie_path text, _pdf_path text, _pdf_sha256 text, _seal_sha256 text,
  _signature_kind text, _ip text, _agent text, _submitted_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; f jsonb; offer jsonb; pid uuid; terms text; proposal_status text := 'formalizada';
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
  terms := left(concat_ws(E'\n',
    'Forma de pagamento: ' || (offer ->> 'payment_method'),
    CASE WHEN coalesce(offer ->> 'financing', '') <> '' THEN 'Financiamento: ' || (offer ->> 'financing') END,
    CASE WHEN coalesce(offer ->> 'fgts', '') <> '' THEN 'FGTS: ' || (offer ->> 'fgts') END,
    CASE WHEN coalesce(offer ->> 'deadline_days', '') <> '' THEN 'Prazo para pagamento/escritura: ' || (offer ->> 'deadline_days') END,
    nullif(offer ->> 'conditions_text', '')), 3000);

  INSERT INTO public.proposal_link_submissions (link_id, protocol, form, signature_path, selfie_path, pdf_path, pdf_sha256, seal_sha256, signature_kind, auth_method, signature_level, ip, user_agent, submitted_at)
  VALUES (l.id, _protocol, f, _signature_path, _selfie_path, _pdf_path, _pdf_sha256, _seal_sha256, left(_signature_kind, 20), a._method, 'simple', left(_ip, 80), left(_agent, 300), coalesce(_submitted_at, now()));

  INSERT INTO public.purchase_proposals (broker_id, created_by, property_code, property_address, buyer_name, asking_value, offered_value, down_payment, payment_terms,
                                         proposal_date, valid_until, status, notes, attachment_path, attachment_name, is_fifty, fifty_broker_id, lead_id, manager_broker_ids)
  VALUES (l.broker_id, l.created_by, l.property_code, l.property_address, f -> 'proponent' ->> 'name', l.asking_value, (offer ->> 'value')::numeric, (offer ->> 'down_payment')::numeric, terms,
          (coalesce(_submitted_at, now()) AT TIME ZONE 'America/Sao_Paulo')::date, nullif(offer ->> 'valid_until', '')::date, proposal_status,
          left('Proposta enviada pelo cliente por link (protocolo ' || _protocol || ').' || coalesce(E'\n' || nullif(offer ->> 'notes', ''), ''), 2000),
          _pdf_path, 'Proposta assinada ' || _protocol || '.pdf', coalesce(array_length(l.co_broker_ids, 1), 0) > 0, l.co_broker_ids[1], l.lead_id, l.manager_broker_ids)
  RETURNING id INTO pid;

  UPDATE public.proposal_links SET status = 'submitted', submitted_at = coalesce(_submitted_at, now()), proposal_id = pid WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'form_submitted', _ip, _agent, jsonb_build_object('protocol', _protocol));
  PERFORM public.proposal_link_log(l.id, 'selfie_captured', _ip, _agent, '{}'::jsonb);
  PERFORM public.proposal_link_log(l.id, 'signed', _ip, _agent, jsonb_build_object('signature_kind', left(_signature_kind, 20), 'pdf_sha256', _pdf_sha256, 'seal_sha256', _seal_sha256));

  -- Lead de origem passa para "Proposta" (se a regra de documentos do lead recusar, a proposta continua criada).
  IF l.lead_id IS NOT NULL THEN
    BEGIN
      UPDATE public.leads SET stage = 'proposal', proposal_status = 'formalizada' WHERE id = l.lead_id AND stage IN ('new', 'contacted', 'visit');
      INSERT INTO public.lead_activities (lead_id, kind, body, actor) VALUES (l.lead_id, 'proposal_sent', left('Cliente preencheu e assinou a proposta pelo link (protocolo ' || _protocol || ').', 2000), NULL);
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;
  RETURN jsonb_build_object('ok', true, 'protocol', _protocol, 'proposal_id', pid, 'link_id', l.id, 'broker_id', l.broker_id, 'created_by', l.created_by,
                            'property_code', l.property_code, 'proponent_name', f -> 'proponent' ->> 'name', 'co_broker_ids', l.co_broker_ids, 'manager_broker_ids', l.manager_broker_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.proposal_link_log(uuid, text, text, text, jsonb), public.proposal_link_peek(text, text), public.proposal_link_authenticate(text, text, text, text, text),
  public.proposal_link_unlock(text, text, text, text, text), public.proposal_link_clean_form(jsonb),
  public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.proposal_link_log(uuid, text, text, text, jsonb), public.proposal_link_peek(text, text), public.proposal_link_authenticate(text, text, text, text, text),
  public.proposal_link_unlock(text, text, text, text, text), public.proposal_link_clean_form(jsonb),
  public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) TO service_role;

-- Verificação pública do PDF final desta proposta (protocolo PRP-... ou hash SHA-256 do PDF): devolve só o necessário, nenhum nome ou imagem.
CREATE OR REPLACE FUNCTION public.proposal_link_verify(_code_or_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v text := btrim(coalesce(_code_or_hash, '')); s public.proposal_link_submissions; chain_ok boolean := true; prev text := ''; e record; expected text; total integer := 0;
BEGIN
  IF upper(v) ~ '^PRP-[0-9]{6}-[0-9A-F]{6}$' THEN SELECT * INTO s FROM public.proposal_link_submissions WHERE protocol = upper(v);
  ELSIF lower(v) ~ '^[0-9a-f]{64}$' THEN SELECT * INTO s FROM public.proposal_link_submissions WHERE pdf_sha256 = lower(v) OR seal_sha256 = lower(v);
  ELSE RETURN NULL; END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;
  FOR e IN SELECT * FROM public.proposal_link_events WHERE link_id = s.link_id ORDER BY id LOOP
    total := total + 1;
    expected := public.esign_sha256(prev || '|' || e.link_id::text || '|' || e.event || '|' || to_char(e.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || e.meta::text || '|' || coalesce(e.ip, ''));
    IF e.prev_hash <> prev OR e.hash <> expected THEN chain_ok := false; END IF;
    prev := e.hash;
  END LOOP;
  RETURN jsonb_build_object('kind', 'proposal_link', 'protocol', s.protocol, 'submitted_at', s.submitted_at, 'pdf_sha256', s.pdf_sha256, 'seal_sha256', s.seal_sha256,
                            'signature_level', s.signature_level, 'auth_method', s.auth_method, 'events', total, 'chain_ok', chain_ok);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_verify(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_verify(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_verify(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_verify(text) TO anon, authenticated'; END IF; END $g$;

-- Tempo real: o corretor (e parceiros) recebem o aviso quando o cliente conclui (RLS filtra quem enxerga cada linha).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'proposal_links') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.proposal_links;
  END IF;
END $$;
