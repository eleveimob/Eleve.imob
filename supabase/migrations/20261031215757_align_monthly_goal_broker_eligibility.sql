-- Alinha a seleção de metas ao modelo atual de perfis e brokers. A meta é
-- sempre associada ao broker_id estável; o nome retornado é apenas apresentação.
-- Esta migration complementa as políticas de staff já existentes e não as troca.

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
  IF NOT (public.is_admin() OR public.eleve_staff_can('goals', true)) THEN
    RAISE EXCEPTION 'Você não tem permissão para definir metas.' USING ERRCODE = '42501';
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
  -- Preserva metas históricas de ex-colaboradores, mas bloqueia qualquer meta
  -- atual ou futura direcionada a uma conta inelegível, inclusive por API.
  IF reference_month >= current_month
     AND NOT public.is_eligible_monthly_goal_broker(NEW.broker_id) THEN
    RAISE EXCEPTION 'A meta individual só pode ser atribuída a corretor ativo e aprovado.'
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

NOTIFY pgrst, 'reload schema';
