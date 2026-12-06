-- Modo desenvolvedor: acesso integral e ilimitado a 100% dos dados, inclusive o que nem o gestor alcança (financeiro pessoal etc.).
-- Contas de desenvolvedor só existem por esta migração (não há tela nem função que conceda o título a outra conta).
--   Arthur (arthur.barcellos@live.com): gestor de base, modo desenvolvedor ligado.
--   Bruno Borges: função "Desenvolvedor/Corretor". No dia a dia é corretor; em Configurações liga o modo desenvolvedor e passa a ter tudo.
-- Ligar o modo concede o papel de gestor (admin) à conta; desligar tira esse papel de quem não é gestor de base. Por isso todas as
-- regras de gestor do sistema (banco, funções de servidor e telas) valem sem nenhuma outra mudança. Idempotente.

CREATE TABLE IF NOT EXISTS public.developer_access (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  mode_on boolean NOT NULL DEFAULT false,
  -- true: a conta já é gestor; desligar o modo não tira o papel de gestor
  base_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.developer_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS developer_access_own_read ON public.developer_access;
CREATE POLICY developer_access_own_read ON public.developer_access FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
-- sem política de escrita: ninguém altera por API; só set_developer_mode (a própria conta) e migrações.

INSERT INTO public.developer_access (user_id, mode_on, base_admin)
SELECT p.id, true, true FROM public.profiles p WHERE lower(p.email) = 'arthur.barcellos@live.com'
ON CONFLICT (user_id) DO UPDATE SET base_admin = true;

INSERT INTO public.developer_access (user_id, mode_on, base_admin)
SELECT p.id, false, false FROM public.profiles p WHERE lower(p.email) = 'brunoborgesdossantos01@gmail.com'
ON CONFLICT (user_id) DO NOTHING;

-- Bruno: função normal = corretor (o modo desenvolvedor devolve o acesso total quando ele ligar).
DO $$
DECLARE bruno uuid;
BEGIN
  SELECT d.user_id INTO bruno FROM public.developer_access d JOIN public.profiles p ON p.id = d.user_id
  WHERE lower(p.email) = 'brunoborgesdossantos01@gmail.com' AND d.base_admin = false AND d.mode_on = false;
  IF bruno IS NOT NULL THEN
    UPDATE public.profiles SET assigned_role = 'corretor' WHERE id = bruno;
    DELETE FROM public.user_roles WHERE user_id = bruno AND role IN ('admin', 'manager');
    INSERT INTO public.user_roles (user_id, role) SELECT bruno, 'viewer'::public.app_role WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = bruno AND role = 'viewer');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_developer_mode()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(EXISTS (
    SELECT 1 FROM public.developer_access d JOIN public.profiles p ON p.id = d.user_id
    WHERE d.user_id = (SELECT auth.uid()) AND d.mode_on AND p.approved IS TRUE AND p.access_status = 'approved'
  ), false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.is_developer_mode()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.is_developer_mode() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.is_developer_mode()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_developer_mode() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.my_developer_access()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT jsonb_build_object('enabled', true, 'mode', d.mode_on, 'base_admin', d.base_admin) FROM public.developer_access d WHERE d.user_id = (SELECT auth.uid())), jsonb_build_object('enabled', false, 'mode', false, 'base_admin', false));
$$;
DO $g$ BEGIN IF to_regprocedure('public.my_developer_access()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_developer_access() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_developer_access()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_developer_access() TO authenticated'; END IF; END $g$;

-- Liga/desliga o modo (só a própria conta, e só se for de desenvolvedor). Ligar concede o papel de gestor; desligar o retira de quem não é gestor de base.
CREATE OR REPLACE FUNCTION public.set_developer_mode(_on boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  dev public.developer_access%ROWTYPE;
BEGIN
  SELECT * INTO dev FROM public.developer_access WHERE user_id = me;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta conta não é de desenvolvedor.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND approved IS TRUE AND access_status = 'approved') THEN RAISE EXCEPTION 'Conta não aprovada.'; END IF;
  UPDATE public.developer_access SET mode_on = _on, updated_at = now() WHERE user_id = me;
  IF _on THEN
    INSERT INTO public.user_roles (user_id, role) SELECT me, 'admin'::public.app_role WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'admin');
  ELSIF NOT dev.base_admin THEN
    DELETE FROM public.user_roles WHERE user_id = me AND role IN ('admin', 'manager');
    INSERT INTO public.user_roles (user_id, role) SELECT me, 'viewer'::public.app_role WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'viewer');
  END IF;
  -- Registro na auditoria de perfis (quando a migração de perfis já existe).
  IF to_regclass('public.rbac_audit_log') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.rbac_audit_log (actor, action, target_user, detail) VALUES ($1, $2, $1, $3)'
      USING me, CASE WHEN _on THEN 'developer_mode_on' ELSE 'developer_mode_off' END, jsonb_build_object('base_admin', dev.base_admin);
  END IF;
  RETURN jsonb_build_object('enabled', true, 'mode', _on, 'base_admin', dev.base_admin);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.set_developer_mode(boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_developer_mode(boolean) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_developer_mode(boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.set_developer_mode(boolean) TO authenticated'; END IF; END $g$;

-- 100% dos dados: tabelas "só do dono" (que nem o gestor lê) também abrem para o modo desenvolvedor.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['personal_incomes', 'personal_expenses', 'assistant_memory', 'active_capture_certificates', 'active_capture_notes', 'active_capture_prospects', 'active_capture_query_log',
                           'capture_owner_files', 'certificate_items', 'certificate_parties', 'appointments', 'user_onboarding', 'push_subscriptions', 'sale_alert_acks'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS developer_mode_all ON public.%I', t);
      EXECUTE format('CREATE POLICY developer_mode_all ON public.%I FOR ALL TO authenticated USING (public.is_developer_mode()) WITH CHECK (public.is_developer_mode())', t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['capture_owner_access_log', 'esign_attachments', 'esign_documents', 'esign_events', 'esign_fields', 'esign_files', 'esign_signers', 'whatsapp_messages', 'lead_activities'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS developer_mode_read ON public.%I', t);
      EXECUTE format('CREATE POLICY developer_mode_read ON public.%I FOR SELECT TO authenticated USING (public.is_developer_mode())', t);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
