-- Central de leads separada por corretor + integrações de portal por corretor.
--  * Corretor só enxerga os PRÓPRIOS leads (nem os "sem dono" aparecem mais para ele).
--  * Gestor e Secretária veem todos e direcionam leads para os corretores (roleta primeiro, depois os demais).
--  * Cada corretor tem as próprias integrações (Canal Pro, Chaves na Mão, ImovelWeb) com endereço e chave próprios:
--    o dono do lead vem SEMPRE da integração autenticada no servidor, nunca do conteúdo enviado pelo portal.
-- Depende de 20261030120000_rbac_matrix.sql (funções de perfil). Idempotente.

/* ------------------------------------------------------------------------------------------------ política dos leads */

-- Secretária: vê e direciona todos os leads (página "leads" da matriz).
INSERT INTO public.rbac_role_pages (role, page_key, can_manage, scope) VALUES ('administrativo', 'leads', true, 'all'), ('gerente', 'leads', true, 'team')
ON CONFLICT (role, page_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.eleve_leads_director() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.is_admin() OR (public.eleve_role() = 'administrativo' AND public.eleve_role_can('leads', true)), false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_leads_director()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_leads_director() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_leads_director()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_leads_director() TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "leads read" ON public.leads;
CREATE POLICY "leads read" ON public.leads FOR SELECT TO authenticated USING (
  public.eleve_leads_director()
  OR (public.eleve_approved_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_approved_broker_id() OR public.eleve_approved_broker_id() = ANY (fifty_broker_ids)))
);

DROP POLICY IF EXISTS "leads insert" ON public.leads;
CREATE POLICY "leads insert" ON public.leads FOR INSERT TO authenticated WITH CHECK (
  public.eleve_leads_director()
  OR (public.eleve_approved_broker_id() IS NOT NULL AND owner_broker_id = public.eleve_approved_broker_id())
);

DROP POLICY IF EXISTS "leads update" ON public.leads;
CREATE POLICY "leads update" ON public.leads FOR UPDATE TO authenticated
USING (
  public.eleve_leads_director()
  OR (public.eleve_approved_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_approved_broker_id() OR public.eleve_approved_broker_id() = ANY (fifty_broker_ids)))
)
WITH CHECK (
  public.eleve_leads_director()
  OR (public.eleve_approved_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_approved_broker_id() OR public.eleve_approved_broker_id() = ANY (fifty_broker_ids)))
);

-- A troca de dono só acontece pelo direcionamento (Gestor/Secretária) ou pelo servidor (webhooks e chatbot, sem sessão de usuário).
-- Assim um corretor não consegue "passar" nem "puxar" lead de ninguém, nem editando a requisição.
CREATE OR REPLACE FUNCTION public.leads_guard_owner() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.owner_broker_id IS DISTINCT FROM OLD.owner_broker_id THEN
    IF (SELECT auth.uid()) IS NULL OR public.eleve_leads_director() OR coalesce(current_setting('eleve.lead_assign', true), '') = 'on' THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Somente o Gestor ou a Secretária direcionam leads para outro corretor.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS leads_guard_owner ON public.leads;
CREATE TRIGGER leads_guard_owner BEFORE UPDATE OF owner_broker_id ON public.leads FOR EACH ROW EXECUTE FUNCTION public.leads_guard_owner();

/* ------------------------------------------------------------------------------------------------ direcionar leads */

-- Corretores para direcionar: quem está presente na roleta de hoje vem primeiro (na ordem do sorteio); os demais, como opção secundária.
CREATE OR REPLACE FUNCTION public.lead_targets()
RETURNS TABLE (broker_id uuid, name text, photo_url text, in_roleta boolean, roleta_status text, draw_order integer, open_leads integer, leads_today integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  day_id uuid;
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária direcionam leads.'; END IF;
  SELECT d.id INTO day_id FROM public.attendance_days d WHERE d.attendance_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date LIMIT 1;
  RETURN QUERY
  SELECT b.id, b.name, b.photo_url,
         coalesce(e.status = 'present', false),
         e.status::text,
         e.draw_order::integer,
         (SELECT count(*)::integer FROM public.leads l WHERE l.owner_broker_id = b.id AND l.archived_at IS NULL AND l.stage NOT IN ('won', 'lost')),
         (SELECT count(*)::integer FROM public.leads l WHERE l.owner_broker_id = b.id AND l.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'))
  FROM public.brokers b
  LEFT JOIN public.attendance_entries e ON e.broker_id = b.id AND e.day_id = day_id
  WHERE b.active IS TRUE AND b.archived_at IS NULL
  ORDER BY coalesce(e.status = 'present', false) DESC, e.draw_order NULLS LAST, b.name;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.lead_targets()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.lead_targets() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.lead_targets()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.lead_targets() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.assign_leads(_lead_ids uuid[], _broker_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target_name text;
  changed integer;
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária direcionam leads.'; END IF;
  IF _lead_ids IS NULL OR coalesce(array_length(_lead_ids, 1), 0) = 0 THEN RETURN 0; END IF;
  IF array_length(_lead_ids, 1) > 500 THEN RAISE EXCEPTION 'Direcione no máximo 500 leads por vez.'; END IF;
  IF _broker_id IS NOT NULL THEN
    SELECT b.name INTO target_name FROM public.brokers b WHERE b.id = _broker_id AND b.active IS TRUE AND b.archived_at IS NULL;
    IF target_name IS NULL THEN RAISE EXCEPTION 'Corretor não encontrado ou inativo.'; END IF;
  END IF;
  PERFORM set_config('eleve.lead_assign', 'on', true);
  WITH moved AS (
    UPDATE public.leads SET owner_broker_id = _broker_id, last_activity_at = now()
    WHERE id = ANY (_lead_ids) AND owner_broker_id IS DISTINCT FROM _broker_id
    RETURNING id
  ), logged AS (
    INSERT INTO public.lead_activities (lead_id, kind, body, actor)
    SELECT m.id, 'assigned', CASE WHEN _broker_id IS NULL THEN 'Responsável removido.' ELSE 'Direcionado a ' || target_name || '.' END, (SELECT auth.uid()) FROM moved m
    RETURNING 1
  )
  SELECT count(*)::integer INTO changed FROM moved;
  RETURN changed;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.assign_leads(uuid[], uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.assign_leads(uuid[], uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.assign_leads(uuid[], uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.assign_leads(uuid[], uuid) TO authenticated'; END IF; END $g$;

/* ------------------------------------------------------------------------------------------------ integrações por corretor */

CREATE TABLE IF NOT EXISTS public.broker_lead_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('canal_pro', 'chaves_na_mao', 'imovelweb')),
  secret_hash text,
  account_email text,
  enabled boolean NOT NULL DEFAULT false,
  last_received_at timestamptz,
  received_count integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (broker_id, source)
);
ALTER TABLE public.broker_lead_integrations ENABLE ROW LEVEL SECURITY;
-- Nenhum acesso direto pela API (o hash da chave nunca sai): a leitura e a escrita passam pelas funções abaixo.
REVOKE ALL ON public.broker_lead_integrations FROM anon, authenticated;

-- Cria (se faltar) e devolve as 3 integrações do corretor logado; o gestor pode consultar as de qualquer corretor.
CREATE OR REPLACE FUNCTION public.my_lead_integrations(_broker_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, broker_id uuid, source text, account_email text, enabled boolean, has_secret boolean, last_received_at timestamptz, received_count integer, last_error text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target uuid := coalesce(_broker_id, public.current_broker_id());
BEGIN
  IF target IS NULL THEN RAISE EXCEPTION 'Sua conta ainda não está vinculada a um corretor.'; END IF;
  IF target IS DISTINCT FROM public.current_broker_id() AND NOT public.is_admin() THEN RAISE EXCEPTION 'Você só gerencia as suas próprias integrações.'; END IF;
  INSERT INTO public.broker_lead_integrations (broker_id, source) SELECT target, s FROM unnest(ARRAY['canal_pro', 'chaves_na_mao', 'imovelweb']) s ON CONFLICT (broker_id, source) DO NOTHING;
  RETURN QUERY SELECT i.id, i.broker_id, i.source, i.account_email, i.enabled, (i.secret_hash IS NOT NULL), i.last_received_at, i.received_count, i.last_error
    FROM public.broker_lead_integrations i WHERE i.broker_id = target ORDER BY i.source;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.my_lead_integrations(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_lead_integrations(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_lead_integrations(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_lead_integrations(uuid) TO authenticated'; END IF; END $g$;

-- Grava a chave (só o hash SHA-256), o e-mail da conta no portal e liga/desliga. Só o dono da integração (ou o gestor).
CREATE OR REPLACE FUNCTION public.set_my_lead_integration(_source text, _secret text, _account_email text, _enabled boolean, _broker_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public', 'extensions' AS $$
DECLARE
  target uuid := coalesce(_broker_id, public.current_broker_id());
BEGIN
  IF target IS NULL THEN RAISE EXCEPTION 'Sua conta ainda não está vinculada a um corretor.'; END IF;
  IF target IS DISTINCT FROM public.current_broker_id() AND NOT public.is_admin() THEN RAISE EXCEPTION 'Você só gerencia as suas próprias integrações.'; END IF;
  IF _source NOT IN ('canal_pro', 'chaves_na_mao', 'imovelweb') THEN RAISE EXCEPTION 'Integração desconhecida.'; END IF;
  IF coalesce(btrim(_secret), '') <> '' AND char_length(btrim(_secret)) < 16 THEN RAISE EXCEPTION 'A chave precisa ter pelo menos 16 caracteres.'; END IF;
  INSERT INTO public.broker_lead_integrations (broker_id, source) VALUES (target, _source) ON CONFLICT (broker_id, source) DO NOTHING;
  UPDATE public.broker_lead_integrations SET
    secret_hash = CASE WHEN coalesce(btrim(_secret), '') <> '' THEN encode(extensions.digest(convert_to(btrim(_secret), 'utf8'), 'sha256'), 'hex') ELSE secret_hash END,
    account_email = CASE WHEN _source = 'chaves_na_mao' THEN lower(nullif(btrim(coalesce(_account_email, '')), '')) ELSE account_email END,
    enabled = _enabled AND (secret_hash IS NOT NULL OR coalesce(btrim(_secret), '') <> ''),
    last_error = NULL,
    updated_at = now()
  WHERE broker_id = target AND source = _source;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_lead_integration(text, text, text, boolean, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_my_lead_integration(text, text, text, boolean, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_lead_integration(text, text, text, boolean, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.set_my_lead_integration(text, text, text, boolean, uuid) TO authenticated'; END IF; END $g$;

-- Visão do gestor: quais corretores têm integração própria ligada e quanto chegou (sem chaves).
CREATE OR REPLACE FUNCTION public.broker_lead_integrations_overview()
RETURNS TABLE (broker_id uuid, broker_name text, source text, enabled boolean, last_received_at timestamptz, received_count integer, last_error text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente o gestor.'; END IF;
  RETURN QUERY SELECT i.broker_id, b.name, i.source, i.enabled, i.last_received_at, i.received_count, i.last_error
    FROM public.broker_lead_integrations i JOIN public.brokers b ON b.id = i.broker_id WHERE i.enabled OR i.received_count > 0 ORDER BY b.name, i.source;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.broker_lead_integrations_overview()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.broker_lead_integrations_overview() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.broker_lead_integrations_overview()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.broker_lead_integrations_overview() TO authenticated'; END IF; END $g$;

-- Eventos de entrega: o gestor segue vendo tudo; indica de qual corretor veio (quando a entrega é de integração própria).
ALTER TABLE public.lead_webhook_events ADD COLUMN IF NOT EXISTS broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;

-- ImovelWeb passa a ser aceito como fonte também nos eventos de entrega.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.lead_webhook_events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%source%' LOOP
    EXECUTE format('ALTER TABLE public.lead_webhook_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
