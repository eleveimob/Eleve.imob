-- Metas individuais são exclusivamente de contas de corretor ativas e aprovadas.
-- O registro permanece por broker_id: nome, e-mail e perfil nunca são usados como chave.

CREATE OR REPLACE FUNCTION public.is_eligible_monthly_goal_broker(_broker_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(exists (
    SELECT 1
    FROM public.profiles p
    JOIN public.brokers b ON b.id = p.broker_id
    WHERE p.broker_id = _broker_id
      AND p.approved IS TRUE
      AND p.access_status = 'approved'
      AND p.assigned_role = 'corretor'
      AND b.active IS TRUE
      AND b.archived_at IS NULL
  ), false);
$$;

DO $g$ BEGIN IF to_regprocedure('public.is_eligible_monthly_goal_broker(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.is_eligible_monthly_goal_broker(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.monthly_goal_broker_candidates()
RETURNS TABLE (broker_id uuid, broker_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode consultar corretores elegíveis para metas.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT b.id, b.name
  FROM public.brokers b
  JOIN public.profiles p ON p.broker_id = b.id
  WHERE public.is_eligible_monthly_goal_broker(b.id)
  ORDER BY b.name, b.id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.monthly_goal_broker_candidates()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.monthly_goal_broker_candidates() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.monthly_goal_broker_candidates()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.monthly_goal_broker_candidates() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.guard_monthly_goal_broker()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  reference_month date := make_date(NEW.year, NEW.month, 1);
  current_month date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  -- Históricos anteriores continuam legíveis mesmo que a conta tenha sido
  -- desativada/removida. Para o presente e futuro, não existe bypass por API.
  IF reference_month >= current_month
     AND NOT public.is_eligible_monthly_goal_broker(NEW.broker_id) THEN
    RAISE EXCEPTION 'A meta individual só pode ser atribuída a uma conta de corretor ativa e aprovada.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.guard_monthly_goal_broker()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.guard_monthly_goal_broker() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS monthly_goals_guard_broker ON public.monthly_goals;
CREATE TRIGGER monthly_goals_guard_broker
BEFORE INSERT OR UPDATE OF broker_id, month, year, sales_target, vgv_target,
  captures_target, capture_value_target ON public.monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.guard_monthly_goal_broker();

-- Corretor só enxerga a própria meta; gestor vê todas para o ranking e a tela
-- de metas. Isso remove a leitura de objetivos de colegas no dashboard privado.
DROP POLICY IF EXISTS "goals read approved" ON public.monthly_goals;
CREATE POLICY "goals read own or manager" ON public.monthly_goals
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

CREATE OR REPLACE FUNCTION public.audit_monthly_goal_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.rbac_audit_log (actor, action, target_broker, detail)
  VALUES (
    (SELECT auth.uid()),
    CASE WHEN TG_OP = 'INSERT' THEN 'monthly_goal_created' ELSE 'monthly_goal_changed' END,
    NEW.broker_id,
    jsonb_build_object(
      'goal_id', NEW.id,
      'month', NEW.month,
      'year', NEW.year,
      'from', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE jsonb_build_object('sales_target', OLD.sales_target, 'vgv_target', OLD.vgv_target) END,
      'to', jsonb_build_object('sales_target', NEW.sales_target, 'vgv_target', NEW.vgv_target)
    )
  );
  RETURN NEW;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.audit_monthly_goal_change()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.audit_monthly_goal_change() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS monthly_goals_audit ON public.monthly_goals;
CREATE TRIGGER monthly_goals_audit
AFTER INSERT OR UPDATE OF sales_target, vgv_target, captures_target, capture_value_target ON public.monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.audit_monthly_goal_change();

NOTIFY pgrst, 'reload schema';
