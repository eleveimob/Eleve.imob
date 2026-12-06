-- RBAC por perfil e isolamento por conta/equipe, aplicado no banco (RLS + funções).
-- Perfis (profiles.assigned_role): gestor, gerente, administrativo (Secretária), juridico, corretor.
-- O perfil "gestor" é sempre o papel admin em user_roles (verificado por is_admin()); os demais vêm de profiles.assigned_role,
-- que o usuário NÃO consegue alterar (profiles só tem escrita para o gestor; a mudança de perfil passa por set_user_access_role).
-- A matriz abaixo (rbac_role_pages) é espelhada em src/lib/rbac.ts; src/lib/rbac.test.ts confere que as duas são idênticas.
-- Idempotente: pode ser executada mais de uma vez.

/* ----------------------------------------------------------------------------------------- matriz de páginas por perfil */

CREATE TABLE IF NOT EXISTS public.rbac_role_pages (
  role text NOT NULL CHECK (role IN ('gerente', 'administrativo', 'juridico')),
  page_key text NOT NULL,
  can_manage boolean NOT NULL DEFAULT false,
  -- all: todas as linhas; team: só a equipe do gerente (políticas próprias abaixo)
  scope text NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'team')),
  PRIMARY KEY (role, page_key)
);
ALTER TABLE public.rbac_role_pages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_role_pages_read ON public.rbac_role_pages;
CREATE POLICY rbac_role_pages_read ON public.rbac_role_pages FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS rbac_role_pages_admin ON public.rbac_role_pages;
CREATE POLICY rbac_role_pages_admin ON public.rbac_role_pages FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DELETE FROM public.rbac_role_pages;
INSERT INTO public.rbac_role_pages (role, page_key, can_manage, scope) VALUES
  -- GERENTE: quase tudo, restrito à equipe; sem financeiro geral, sem vendas totais da imobiliária, sem backups
  ('gerente', 'dashboard', false, 'team'),
  ('gerente', 'attendance', false, 'all'),
  ('gerente', 'sales', true, 'team'),
  ('gerente', 'proposals', true, 'team'),
  ('gerente', 'captures', true, 'team'),
  ('gerente', 'opportunities', false, 'all'),
  ('gerente', 'property_search', true, 'all'),
  ('gerente', 'property_description', true, 'all'),
  ('gerente', 'contracts', false, 'all'),
  ('gerente', 'documents', false, 'all'),
  ('gerente', 'institutional', false, 'all'),
  ('gerente', 'useful_links', false, 'all'),
  ('gerente', 'watermark', true, 'all'),
  ('gerente', 'goals', false, 'team'),
  ('gerente', 'sales_results', false, 'team'),
  ('gerente', 'brokers', false, 'team'),
  ('gerente', 'schedules', false, 'all'),
  ('gerente', 'whatsapp', false, 'team'),
  ('gerente', 'leads', true, 'team'),
  ('gerente', 'market', false, 'all'),
  -- SECRETÁRIA (administrativo): só o operacional
  ('administrativo', 'dashboard', false, 'all'),
  ('administrativo', 'attendance', true, 'all'),
  ('administrativo', 'documents', false, 'all'),
  ('administrativo', 'useful_links', false, 'all'),
  ('administrativo', 'brokers', false, 'all'),
  ('administrativo', 'financial', true, 'all'),
  ('administrativo', 'schedules', false, 'all'),
  ('administrativo', 'leads', true, 'all'),
  -- JURÍDICO: tudo, exceto financeiro geral e totais da imobiliária
  ('juridico', 'dashboard', false, 'all'),
  ('juridico', 'attendance', false, 'all'),
  ('juridico', 'sales', false, 'all'),
  ('juridico', 'proposals', true, 'all'),
  ('juridico', 'captures', true, 'all'),
  ('juridico', 'opportunities', false, 'all'),
  ('juridico', 'property_search', true, 'all'),
  ('juridico', 'property_description', true, 'all'),
  ('juridico', 'contracts', true, 'all'),
  ('juridico', 'documents', true, 'all'),
  ('juridico', 'institutional', false, 'all'),
  ('juridico', 'useful_links', false, 'all'),
  ('juridico', 'watermark', true, 'all'),
  ('juridico', 'goals', false, 'all'),
  ('juridico', 'brokers', false, 'all'),
  ('juridico', 'schedules', false, 'all'),
  ('juridico', 'whatsapp', false, 'all'),
  ('juridico', 'market', false, 'all');

/* ----------------------------------------------------------------------------------------- funções de perfil */

-- Perfil do usuário logado: gestor (admin aprovado) ou profiles.assigned_role aprovado; qualquer outro caso vira corretor.
CREATE OR REPLACE FUNCTION public.eleve_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN public.eleve_is_gestor() THEN 'gestor'
    ELSE coalesce((
      SELECT CASE WHEN p.assigned_role IN ('gerente', 'administrativo', 'juridico') THEN p.assigned_role ELSE 'corretor' END
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
    ), 'corretor')
  END;
$$;

-- O perfil (e o acesso à página da matriz) vale para qualquer escopo; quem usa só confere "pode ou não".
CREATE OR REPLACE FUNCTION public.eleve_role_can(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(
    public.eleve_is_gestor() OR EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.rbac_role_pages r ON r.role = p.assigned_role
      WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
        AND r.page_key = _page_key AND (NOT _manage OR r.can_manage)
    ), false);
$$;

-- Equipe do gerente: o próprio corretor e os integrantes das equipes ativas que ele gerencia.
ALTER TABLE public.management_teams ADD COLUMN IF NOT EXISTS sub_manager_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.eleve_manages_team(_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.eleve_is_gestor() OR EXISTS (
    SELECT 1 FROM public.management_teams t
    WHERE t.id = _team_id AND t.active
      AND public.eleve_my_broker_id() IS NOT NULL
      AND public.eleve_my_broker_id() IN (t.manager_broker_id, t.sub_manager_broker_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.eleve_team_broker_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(DISTINCT id), '{}'::uuid[]) FROM (
    SELECT public.eleve_my_broker_id() AS id
    UNION
    SELECT m.broker_id FROM public.management_team_members m
    JOIN public.management_teams t ON t.id = m.team_id
    WHERE t.active AND public.eleve_my_broker_id() IN (t.manager_broker_id, t.sub_manager_broker_id)
    UNION
    SELECT t.manager_broker_id FROM public.management_teams t
    WHERE t.active AND public.eleve_my_broker_id() IN (t.manager_broker_id, t.sub_manager_broker_id)
    UNION
    SELECT t.sub_manager_broker_id FROM public.management_teams t
    WHERE t.active AND public.eleve_my_broker_id() IN (t.manager_broker_id, t.sub_manager_broker_id)
  ) ids WHERE id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.eleve_is_team_manager(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.eleve_role() = 'gerente' AND public.eleve_role_can(_page_key, _manage) AND public.has_page_access(_page_key, _manage);
$$;

-- Perfis de equipe (gerente, secretária, jurídico) só passam por esta função nas políticas "staff": exige a permissão da conta
-- E que a matriz do perfil libere a página com escopo total. Páginas de escopo "team" têm políticas próprias.
CREATE OR REPLACE FUNCTION public.eleve_staff_can(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(
    public.has_page_access(_page_key, _manage) AND EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.rbac_role_pages r ON r.role = p.assigned_role
      WHERE p.id = (SELECT auth.uid()) AND p.approved AND p.access_status = 'approved'
        AND r.page_key = _page_key AND r.scope = 'all' AND (NOT _manage OR r.can_manage)
    ), false);
$$;

/* ----------------------------------------------------------------------------------------- RLS: equipe do gerente */

DROP POLICY IF EXISTS eleve_team_sales_read ON public.sales;
CREATE POLICY eleve_team_sales_read ON public.sales FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('sales') AND (broker_id = ANY (public.eleve_team_broker_ids()) OR fifty_broker_id = ANY (public.eleve_team_broker_ids())));

DROP POLICY IF EXISTS eleve_team_rentals_read ON public.rentals;
CREATE POLICY eleve_team_rentals_read ON public.rentals FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('sales') AND broker_id = ANY (public.eleve_team_broker_ids()));

DROP POLICY IF EXISTS eleve_team_proposals_read ON public.purchase_proposals;
CREATE POLICY eleve_team_proposals_read ON public.purchase_proposals FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('proposals') AND (broker_id = ANY (public.eleve_team_broker_ids()) OR fifty_broker_id = ANY (public.eleve_team_broker_ids())));
DROP POLICY IF EXISTS eleve_team_proposals_write ON public.purchase_proposals;
CREATE POLICY eleve_team_proposals_write ON public.purchase_proposals FOR UPDATE TO authenticated
  USING (public.eleve_is_team_manager('proposals', true) AND broker_id = ANY (public.eleve_team_broker_ids()))
  WITH CHECK (public.eleve_is_team_manager('proposals', true) AND broker_id = ANY (public.eleve_team_broker_ids()));

DROP POLICY IF EXISTS eleve_team_captures_read ON public.property_captures;
CREATE POLICY eleve_team_captures_read ON public.property_captures FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('captures') AND (broker_id = ANY (public.eleve_team_broker_ids()) OR fifty_broker_id = ANY (public.eleve_team_broker_ids()) OR co_broker_ids && public.eleve_team_broker_ids()));
DROP POLICY IF EXISTS eleve_team_captures_write ON public.property_captures;
CREATE POLICY eleve_team_captures_write ON public.property_captures FOR UPDATE TO authenticated
  USING (public.eleve_is_team_manager('captures', true) AND broker_id = ANY (public.eleve_team_broker_ids()))
  WITH CHECK (public.eleve_is_team_manager('captures', true) AND broker_id = ANY (public.eleve_team_broker_ids()));

DROP POLICY IF EXISTS eleve_team_goals_read ON public.monthly_goals;
CREATE POLICY eleve_team_goals_read ON public.monthly_goals FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('goals') AND broker_id = ANY (public.eleve_team_broker_ids()));

DROP POLICY IF EXISTS eleve_team_leads_read ON public.leads;
CREATE POLICY eleve_team_leads_read ON public.leads FOR SELECT TO authenticated
  USING (public.eleve_role() = 'gerente' AND owner_broker_id = ANY (public.eleve_team_broker_ids()));
DROP POLICY IF EXISTS eleve_team_leads_write ON public.leads;
CREATE POLICY eleve_team_leads_write ON public.leads FOR UPDATE TO authenticated
  USING (public.eleve_role() = 'gerente' AND owner_broker_id = ANY (public.eleve_team_broker_ids()))
  WITH CHECK (public.eleve_role() = 'gerente' AND owner_broker_id = ANY (public.eleve_team_broker_ids()));

-- Corretores: o gerente vê só a equipe; Secretária e Jurídico veem todos (leitura).
DROP POLICY IF EXISTS eleve_staff_brokers_read ON public.brokers;
CREATE POLICY eleve_staff_brokers_read ON public.brokers FOR SELECT TO authenticated
  USING (public.eleve_role() IN ('administrativo', 'juridico') AND public.eleve_role_can('brokers'));
DROP POLICY IF EXISTS eleve_team_brokers_read ON public.brokers;
CREATE POLICY eleve_team_brokers_read ON public.brokers FOR SELECT TO authenticated
  USING (public.eleve_is_team_manager('brokers') AND id = ANY (public.eleve_team_broker_ids()));

-- Secretária: vendas e locações ASSINADAS (para o Financeiro); sem vendas pendentes ou canceladas.
DROP POLICY IF EXISTS eleve_secretary_signed_sales_read ON public.sales;
CREATE POLICY eleve_secretary_signed_sales_read ON public.sales FOR SELECT TO authenticated
  USING (public.eleve_role() = 'administrativo' AND public.eleve_staff_can('financial') AND status::text = 'signed');
DROP POLICY IF EXISTS eleve_secretary_signed_rentals_read ON public.rentals;
CREATE POLICY eleve_secretary_signed_rentals_read ON public.rentals FOR SELECT TO authenticated
  USING (public.eleve_role() = 'administrativo' AND public.eleve_staff_can('financial') AND status = 'signed');

/* ----------------------------------------------------------------------------------------- RLS: financeiro geral é do Gestor */

-- Despesas e relatórios gerais da imobiliária: só o gestor (nem Secretária, nem Gerente, nem Jurídico).
DROP POLICY IF EXISTS eleve_staff_financial_expenses_write ON public.financial_expenses;
DROP POLICY IF EXISTS eleve_staff_financial_expenses_read ON public.financial_expenses;
-- Pagamentos: a Secretária lê; toda mudança de estado passa pelas funções abaixo (não há escrita direta para perfis de equipe).
DROP POLICY IF EXISTS eleve_staff_financial_payments_write ON public.financial_payments;
DROP POLICY IF EXISTS eleve_staff_financial_payment_resets_write ON public.financial_payment_resets;

/* ----------------------------------------------------------------------------------------- RLS: escalas, roleta */

-- Corretor não lê a tabela de plantões: baixa a escala da semana por duty_week_for_download().
DROP POLICY IF EXISTS "duty schedules team read" ON public.duty_schedules;
CREATE POLICY "duty schedules team read" ON public.duty_schedules FOR SELECT TO authenticated USING (public.eleve_role_can('schedules'));
DROP POLICY IF EXISTS "duty prefs team read" ON public.broker_duty_prefs;
CREATE POLICY "duty prefs team read" ON public.broker_duty_prefs FOR SELECT TO authenticated USING (public.eleve_role_can('schedules'));
DROP POLICY IF EXISTS "unavailability team read" ON public.broker_unavailability;
CREATE POLICY "unavailability team read" ON public.broker_unavailability FOR SELECT TO authenticated USING (public.eleve_role_can('schedules'));

DROP POLICY IF EXISTS eleve_staff_attendance_days_read ON public.attendance_days;
CREATE POLICY eleve_staff_attendance_days_read ON public.attendance_days FOR SELECT TO authenticated USING (public.eleve_role() <> 'corretor' AND public.eleve_role_can('attendance'));
DROP POLICY IF EXISTS eleve_staff_attendance_days_write ON public.attendance_days;
CREATE POLICY eleve_staff_attendance_days_write ON public.attendance_days FOR ALL TO authenticated USING (public.eleve_role() = 'administrativo' AND public.eleve_role_can('attendance', true)) WITH CHECK (public.eleve_role() = 'administrativo' AND public.eleve_role_can('attendance', true));
DROP POLICY IF EXISTS eleve_staff_attendance_entries_read ON public.attendance_entries;
CREATE POLICY eleve_staff_attendance_entries_read ON public.attendance_entries FOR SELECT TO authenticated USING (public.eleve_role() <> 'corretor' AND public.eleve_role_can('attendance'));
DROP POLICY IF EXISTS eleve_staff_attendance_entries_write ON public.attendance_entries;
CREATE POLICY eleve_staff_attendance_entries_write ON public.attendance_entries FOR ALL TO authenticated USING (public.eleve_role() = 'administrativo' AND public.eleve_role_can('attendance', true)) WITH CHECK (public.eleve_role() = 'administrativo' AND public.eleve_role_can('attendance', true));

-- Escala da semana vigente para o botão "Baixar escala" do Dashboard (qualquer conta aprovada), sem abrir a tabela inteira.
CREATE OR REPLACE FUNCTION public.duty_week_for_download()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  s public.duty_schedules%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved') THEN
    RAISE EXCEPTION 'Acesso não autorizado.';
  END IF;
  SELECT * INTO s FROM public.duty_schedules d
  WHERE d.start_date <= today AND today <= d.start_date + (d.days - 1)
  ORDER BY d.updated_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'id', s.id, 'title', s.title, 'start_date', s.start_date, 'days', s.days, 'locations', s.locations,
    'assignments', s.assignments, 'colors', s.colors, 'broker_ids', to_jsonb(s.broker_ids), 'updated_at', s.updated_at,
    'brokers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name)) FROM public.brokers b WHERE b.id = ANY (s.broker_ids)), '[]'::jsonb)
  );
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.duty_week_for_download()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.duty_week_for_download() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.duty_week_for_download()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.duty_week_for_download() TO authenticated'; END IF; END $g$;

/* ----------------------------------------------------------------------------------------- auditoria */

CREATE TABLE IF NOT EXISTS public.rbac_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  actor uuid,
  action text NOT NULL,
  target_user uuid,
  target_broker uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.rbac_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_audit_log_read ON public.rbac_audit_log;
CREATE POLICY rbac_audit_log_read ON public.rbac_audit_log FOR SELECT TO authenticated USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.rbac_audit_profile_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.assigned_role IS DISTINCT FROM OLD.assigned_role THEN
    INSERT INTO public.rbac_audit_log (actor, action, target_user, detail)
    VALUES ((SELECT auth.uid()), 'role_changed', NEW.id, jsonb_build_object('from', OLD.assigned_role, 'to', NEW.assigned_role, 'email', NEW.email));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS rbac_audit_profile_role ON public.profiles;
CREATE TRIGGER rbac_audit_profile_role AFTER UPDATE OF assigned_role ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.rbac_audit_profile_role();

CREATE OR REPLACE FUNCTION public.rbac_audit_team_link() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.rbac_audit_log (actor, action, target_broker, detail)
  VALUES ((SELECT auth.uid()), CASE TG_OP WHEN 'INSERT' THEN 'team_link_added' ELSE 'team_link_removed' END,
          coalesce(NEW.broker_id, OLD.broker_id), jsonb_build_object('team_id', coalesce(NEW.team_id, OLD.team_id)));
  RETURN coalesce(NEW, OLD);
END;
$$;
DROP TRIGGER IF EXISTS rbac_audit_team_link ON public.management_team_members;
CREATE TRIGGER rbac_audit_team_link AFTER INSERT OR DELETE ON public.management_team_members FOR EACH ROW EXECUTE FUNCTION public.rbac_audit_team_link();

CREATE OR REPLACE FUNCTION public.rbac_audit_team_manager() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.manager_broker_id IS DISTINCT FROM OLD.manager_broker_id THEN
    INSERT INTO public.rbac_audit_log (actor, action, target_broker, detail)
    VALUES ((SELECT auth.uid()), 'team_manager_changed', NEW.manager_broker_id, jsonb_build_object('team_id', NEW.id, 'from', OLD.manager_broker_id, 'to', NEW.manager_broker_id));
  END IF;
  IF NEW.sub_manager_broker_id IS DISTINCT FROM OLD.sub_manager_broker_id THEN
    INSERT INTO public.rbac_audit_log (actor, action, target_broker, detail)
    VALUES ((SELECT auth.uid()), 'team_sub_manager_changed', NEW.sub_manager_broker_id, jsonb_build_object('team_id', NEW.id, 'from', OLD.sub_manager_broker_id, 'to', NEW.sub_manager_broker_id));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS rbac_audit_team_manager ON public.management_teams;
CREATE TRIGGER rbac_audit_team_manager AFTER UPDATE OF manager_broker_id, sub_manager_broker_id ON public.management_teams
  FOR EACH ROW EXECUTE FUNCTION public.rbac_audit_team_manager();

/* ----------------------------------------------------------------------------------------- atribuição de perfil (só o Gestor) */

CREATE OR REPLACE FUNCTION public.set_user_access_role(_target_user_id uuid, _role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  admins integer;
  was_admin boolean;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente o gestor pode atribuir perfis.'; END IF;
  IF _role NOT IN ('gestor', 'gerente', 'administrativo', 'juridico', 'corretor') THEN RAISE EXCEPTION 'Perfil inválido.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _target_user_id) THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;

  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _target_user_id AND role = 'admin') INTO was_admin;
  IF was_admin AND _role <> 'gestor' THEN
    SELECT count(*) INTO admins FROM public.user_roles r JOIN public.profiles p ON p.id = r.user_id WHERE r.role = 'admin' AND p.approved IS TRUE AND p.access_status = 'approved';
    IF admins <= 1 THEN RAISE EXCEPTION 'Não é possível remover o último gestor do sistema.'; END IF;
  END IF;

  UPDATE public.profiles SET assigned_role = _role WHERE id = _target_user_id;
  DELETE FROM public.user_roles WHERE user_id = _target_user_id;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (_target_user_id, CASE _role WHEN 'gestor' THEN 'admin'::public.app_role WHEN 'gerente' THEN 'manager'::public.app_role ELSE 'viewer'::public.app_role END);

  -- Perfis de equipe recebem as páginas da matriz; o corretor mantém as permissões que já tinha.
  IF _role IN ('gerente', 'administrativo', 'juridico') THEN
    DELETE FROM public.user_page_permissions WHERE user_id = _target_user_id;
    INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
    SELECT _target_user_id, r.page_key, r.can_manage FROM public.rbac_role_pages r
    WHERE r.role = _role AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads');
  END IF;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.set_user_access_role(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_user_access_role(uuid, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_user_access_role(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.set_user_access_role(uuid, text) TO authenticated'; END IF; END $g$;

/* ----------------------------------------------------------------------------------------- autorização de pagamento: gerada → assinada → paga */

ALTER TABLE public.financial_payments ADD COLUMN IF NOT EXISTS signed_at timestamptz;
ALTER TABLE public.financial_payments ADD COLUMN IF NOT EXISTS signed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Histórico: o que já estava pago é considerado assinado (pelo mesmo registro de quem pagou).
UPDATE public.financial_payments SET signed_at = coalesce(paid_at, authorization_generated_at), signed_by = paid_by
WHERE payment_status = 'paid' AND signed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.financial_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid,
  sale_id uuid,
  action text NOT NULL CHECK (action IN ('generated', 'signed', 'paid', 'reset')),
  actor uuid,
  actor_role text
);
ALTER TABLE public.financial_payment_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_payment_events_read ON public.financial_payment_events;
CREATE POLICY financial_payment_events_read ON public.financial_payment_events FOR SELECT TO authenticated
  USING (public.is_admin() OR public.eleve_staff_can('financial'));

-- Nenhum cliente altera estado/assinatura/pagamento por UPDATE ou INSERT direto: só as funções abaixo (que ligam a chave local).
CREATE OR REPLACE FUNCTION public.financial_payments_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('eleve.payment_rpc', true), '') = 'on' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Autorizações de pagamento só podem ser criadas pelo fluxo oficial (Secretária).';
  END IF;
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status OR NEW.paid_at IS DISTINCT FROM OLD.paid_at OR NEW.paid_by IS DISTINCT FROM OLD.paid_by
     OR NEW.signed_at IS DISTINCT FROM OLD.signed_at OR NEW.signed_by IS DISTINCT FROM OLD.signed_by
     OR NEW.authorization_generated_by IS DISTINCT FROM OLD.authorization_generated_by THEN
    RAISE EXCEPTION 'Estado, assinatura e pagamento só mudam pelo fluxo oficial de autorização.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS financial_payments_guard ON public.financial_payments;
CREATE TRIGGER financial_payments_guard BEFORE INSERT OR UPDATE ON public.financial_payments FOR EACH ROW EXECUTE FUNCTION public.financial_payments_guard();

-- 1) Só a Secretária GERA a autorização.
CREATE OR REPLACE FUNCTION public.generate_financial_authorization(_sale_id uuid, _commission_pct numeric, _captor_broker_id uuid, _manager_broker_id uuid, _captor_broker_2_id uuid DEFAULT NULL::uuid, _seller_prize_amount numeric DEFAULT 0)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_id uuid;
  seller_2_id uuid;
  commission_amount numeric(14,2);
  seller_pool numeric(14,2);
  captor_pool numeric(14,2);
  prize_total numeric(14,2);
  prize_value numeric(14,2) := 0;
  prize_value_2 numeric(14,2) := 0;
  seller_value numeric(14,2);
  seller_value_2 numeric(14,2) := 0;
  captor_value numeric(14,2);
  captor_value_2 numeric(14,2) := 0;
  manager_value numeric(14,2);
  company_value numeric(14,2);
BEGIN
  IF public.eleve_role() <> 'administrativo' OR NOT public.eleve_staff_can('financial', true) THEN
    RAISE EXCEPTION 'Somente a Secretária pode gerar autorizações de pagamento.';
  END IF;
  IF _commission_pct IS NULL OR _commission_pct <= 0 OR _commission_pct > 100 THEN
    RAISE EXCEPTION 'Informe um percentual de comissão válido.';
  END IF;
  IF _seller_prize_amount IS NULL OR _seller_prize_amount < 0 THEN
    RAISE EXCEPTION 'Informe um valor de premiação válido.';
  END IF;
  IF _captor_broker_id IS NULL OR _manager_broker_id IS NULL THEN
    RAISE EXCEPTION 'Captador e gerente são obrigatórios.';
  END IF;
  IF _captor_broker_2_id IS NOT NULL AND _captor_broker_2_id = _captor_broker_id THEN
    RAISE EXCEPTION 'No Fifty de captação, selecione dois captadores diferentes.';
  END IF;
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  IF sale_row.status::text <> 'signed' THEN
    RAISE EXCEPTION 'Somente vendas assinadas podem gerar autorização de pagamento.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_payments WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Esta venda já possui uma autorização financeira registrada.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = sale_row.broker_id) THEN
    RAISE EXCEPTION 'Corretor vendedor não encontrado.';
  END IF;
  seller_2_id := CASE WHEN sale_row.is_fifty = true AND sale_row.fifty_broker_id IS NOT NULL THEN sale_row.fifty_broker_id ELSE NULL END;
  IF seller_2_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = seller_2_id) THEN
    RAISE EXCEPTION 'Segundo corretor vendedor do Fifty não encontrado.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _captor_broker_id) THEN
    RAISE EXCEPTION 'Captador não encontrado.';
  END IF;
  IF _captor_broker_2_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _captor_broker_2_id) THEN
    RAISE EXCEPTION 'Segundo captador do Fifty não encontrado.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _manager_broker_id) THEN
    RAISE EXCEPTION 'Gerente não encontrado.';
  END IF;

  commission_amount := round(sale_row.sale_value * (_commission_pct / 100), 2);
  seller_pool := round(commission_amount * 0.35, 2);
  captor_pool := round(commission_amount * 0.10, 2);
  manager_value := round(commission_amount * 0.05, 2);
  prize_total := round(_seller_prize_amount, 2);

  IF seller_2_id IS NOT NULL THEN
    seller_value := round(seller_pool / 2, 2);
    seller_value_2 := seller_pool - seller_value;
    prize_value := round(prize_total / 2, 2);
    prize_value_2 := prize_total - prize_value;
  ELSE
    seller_value := seller_pool;
    prize_value := prize_total;
  END IF;
  seller_value := seller_value + prize_value;
  seller_value_2 := seller_value_2 + prize_value_2;

  IF _captor_broker_2_id IS NOT NULL THEN
    captor_value := round(captor_pool / 2, 2);
    captor_value_2 := captor_pool - captor_value;
  ELSE
    captor_value := captor_pool;
  END IF;

  company_value := commission_amount - seller_value - seller_value_2 - captor_value - captor_value_2 - manager_value;

  PERFORM set_config('eleve.payment_rpc', 'on', true);
  INSERT INTO public.financial_payments (
    sale_id, brokerage_commission_pct, brokerage_commission_amount, seller_broker_id, seller_broker_2_id,
    captor_broker_id, captor_broker_2_id, manager_broker_id, seller_share_pct, captor_share_pct, manager_share_pct,
    seller_prize_amount, seller_amount, seller_amount_2, captor_amount, captor_amount_2, manager_amount, company_net_amount,
    payment_status, authorization_generated_at, authorization_generated_by, paid_at, paid_by, signed_at, signed_by
  ) VALUES (
    _sale_id, _commission_pct, commission_amount, sale_row.broker_id, seller_2_id,
    _captor_broker_id, _captor_broker_2_id, _manager_broker_id, 35.00, 10.00, 5.00,
    prize_total, seller_value, seller_value_2, captor_value, captor_value_2, manager_value, company_value,
    'authorization_generated', now(), auth.uid(), NULL, NULL, NULL, NULL
  ) RETURNING id INTO payment_id;
  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role) VALUES (payment_id, _sale_id, 'generated', auth.uid(), public.eleve_role());
  RETURN payment_id;
END;
$function$;

-- 2) Só o Gestor ASSINA, e nunca a autorização que ele mesmo gerou.
CREATE OR REPLACE FUNCTION public.sign_financial_authorization(_sale_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  payment_row public.financial_payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente o Gestor pode assinar autorizações de pagamento.'; END IF;
  SELECT * INTO payment_row FROM public.financial_payments WHERE sale_id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'A Secretária ainda não gerou a autorização desta venda.'; END IF;
  IF payment_row.payment_status = 'paid' THEN RAISE EXCEPTION 'Esta autorização já foi paga.'; END IF;
  IF payment_row.signed_at IS NOT NULL THEN RAISE EXCEPTION 'Esta autorização já está assinada.'; END IF;
  IF payment_row.authorization_generated_by IS NOT DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Ninguém assina a própria autorização: outro gestor precisa assinar.';
  END IF;
  PERFORM set_config('eleve.payment_rpc', 'on', true);
  UPDATE public.financial_payments SET signed_at = now(), signed_by = auth.uid(), updated_at = now() WHERE id = payment_row.id;
  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role) VALUES (payment_row.id, _sale_id, 'signed', auth.uid(), 'gestor');
  RETURN payment_row.id;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.sign_financial_authorization(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sign_financial_authorization(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sign_financial_authorization(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.sign_financial_authorization(uuid) TO authenticated'; END IF; END $g$;

-- 3) Só a Secretária PAGA, e só depois da assinatura do Gestor.
CREATE OR REPLACE FUNCTION public.authorize_financial_payment(_sale_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  payment_row public.financial_payments%ROWTYPE;
BEGIN
  IF public.eleve_role() <> 'administrativo' OR NOT public.eleve_staff_can('financial', true) THEN
    RAISE EXCEPTION 'Somente a Secretária pode marcar o pagamento.';
  END IF;
  SELECT * INTO payment_row FROM public.financial_payments WHERE sale_id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gere a autorização de pagamento antes de pagar.'; END IF;
  IF payment_row.payment_status = 'paid' THEN RAISE EXCEPTION 'Esta venda já está marcada como paga.'; END IF;
  IF payment_row.signed_at IS NULL OR payment_row.signed_by IS NULL THEN
    RAISE EXCEPTION 'O pagamento só pode ser feito depois que o Gestor assinar a autorização.';
  END IF;
  PERFORM set_config('eleve.payment_rpc', 'on', true);
  UPDATE public.financial_payments SET payment_status = 'paid', paid_at = now(), paid_by = auth.uid(), updated_at = now() WHERE id = payment_row.id;
  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role) VALUES (payment_row.id, _sale_id, 'paid', auth.uid(), 'administrativo');
  RETURN payment_row.id;
END;
$function$;

-- Desfazer continua exclusivo do Gestor (e fica registrado).
CREATE OR REPLACE FUNCTION public.reset_financial_payment(_sale_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_row public.financial_payments%ROWTYPE;
  reset_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Administrador pode desfazer um pagamento.';
  END IF;
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  SELECT * INTO payment_row FROM public.financial_payments WHERE sale_id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta venda já está pendente e não possui pagamento ou autorização para desfazer.';
  END IF;
  INSERT INTO public.financial_payment_resets (
    original_payment_id, sale_id, property_code, sale_date, sale_value, previous_payment_status,
    brokerage_commission_pct, brokerage_commission_amount, seller_broker_id, seller_broker_2_id,
    captor_broker_id, captor_broker_2_id, manager_broker_id, seller_share_pct, captor_share_pct, manager_share_pct,
    seller_prize_amount, seller_amount, seller_amount_2, captor_amount, captor_amount_2, manager_amount, company_net_amount,
    previous_authorization_generated_at, previous_paid_at, reset_at, reset_by
  ) VALUES (
    payment_row.id, sale_row.id, sale_row.property_code, sale_row.sale_date, sale_row.sale_value, payment_row.payment_status,
    payment_row.brokerage_commission_pct, payment_row.brokerage_commission_amount, payment_row.seller_broker_id, payment_row.seller_broker_2_id,
    payment_row.captor_broker_id, payment_row.captor_broker_2_id, payment_row.manager_broker_id, payment_row.seller_share_pct,
    payment_row.captor_share_pct, payment_row.manager_share_pct, payment_row.seller_prize_amount, payment_row.seller_amount,
    payment_row.seller_amount_2, payment_row.captor_amount, payment_row.captor_amount_2, payment_row.manager_amount,
    payment_row.company_net_amount, payment_row.authorization_generated_at, payment_row.paid_at, now(), auth.uid()
  ) RETURNING id INTO reset_id;
  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role) VALUES (payment_row.id, _sale_id, 'reset', auth.uid(), 'gestor');
  DELETE FROM public.financial_payments WHERE id = payment_row.id;
  RETURN reset_id;
END;
$function$;

NOTIFY pgrst, 'reload schema';
