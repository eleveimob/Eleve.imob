-- Subgerente de equipe: tem a mesma visualização do gerente (equipe, resultados, roleta e escalas da equipe).
-- Gerente e subgerente de uma equipe ativa recebem o perfil "gerente" (se ainda eram corretores) com as páginas padrão do perfil.
-- Idempotente. Depende de 20261030120000_rbac_matrix.sql.

ALTER TABLE public.management_teams
  ADD COLUMN IF NOT EXISTS sub_manager_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS management_teams_sub_manager_idx ON public.management_teams (sub_manager_broker_id);

-- Quem gerencia a equipe: o gerente OU o subgerente (todas as RPCs e políticas de equipe passam por aqui).
CREATE OR REPLACE FUNCTION public.eleve_manages_team(_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.eleve_is_gestor() OR EXISTS (
    SELECT 1 FROM public.management_teams t
    WHERE t.id = _team_id AND t.active
      AND public.eleve_my_broker_id() IS NOT NULL
      AND public.eleve_my_broker_id() IN (t.manager_broker_id, t.sub_manager_broker_id)
  );
$$;

-- Equipe de quem gerencia: o próprio corretor, os integrantes e a dupla gerente/subgerente.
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

-- Gerente ou subgerente que ainda é "corretor" vira "gerente" (mesmo acesso). Gestor e outros perfis de equipe não mudam.
CREATE OR REPLACE FUNCTION public.promote_team_leads() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target record;
BEGIN
  IF NOT NEW.active THEN RETURN NEW; END IF;
  FOR target IN
    SELECT p.id FROM public.profiles p
    WHERE p.broker_id IN (NEW.manager_broker_id, NEW.sub_manager_broker_id)
      AND p.broker_id IS NOT NULL
      AND p.approved IS TRUE AND p.access_status = 'approved'
      AND coalesce(p.assigned_role, 'corretor') IN ('corretor', 'broker')
      AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin')
  LOOP
    UPDATE public.profiles SET assigned_role = 'gerente' WHERE id = target.id;
    DELETE FROM public.user_roles WHERE user_id = target.id;
    INSERT INTO public.user_roles (user_id, role) VALUES (target.id, 'manager'::public.app_role);
    DELETE FROM public.user_page_permissions WHERE user_id = target.id;
    INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
      SELECT target.id, r.page_key, r.can_manage FROM public.rbac_role_pages r WHERE r.role = 'gerente' AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads');
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS promote_team_leads ON public.management_teams;
CREATE TRIGGER promote_team_leads AFTER INSERT OR UPDATE OF manager_broker_id, sub_manager_broker_id, active ON public.management_teams
  FOR EACH ROW EXECUTE FUNCTION public.promote_team_leads();

-- Auditoria também para o subgerente.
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

NOTIFY pgrst, 'reload schema';
