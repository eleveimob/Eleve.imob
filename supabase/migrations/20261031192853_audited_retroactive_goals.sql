-- Migração aplicada no Supabase: 20261031192853.
-- Alterações retroativas de metas somente via RPC de gestor com auditoria.
CREATE TABLE IF NOT EXISTS public.goal_change_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK (scope IN ('company','broker')),
 broker_id uuid,
 goal_year integer NOT NULL,
 goal_month integer NOT NULL CHECK (goal_month BETWEEN 1 AND 12),
 previous_value jsonb,
 new_value jsonb NOT NULL,
 reason text NOT NULL CHECK (length(trim(reason)) >= 10),
 actor uuid NOT NULL REFERENCES auth.users(id),
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goal_change_audit_period_idx ON public.goal_change_audit (goal_year,goal_month,changed_at DESC);
ALTER TABLE public.goal_change_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.goal_change_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.goal_change_audit TO authenticated;
DROP POLICY IF EXISTS goal_change_audit_admin_read ON public.goal_change_audit;
CREATE POLICY goal_change_audit_admin_read ON public.goal_change_audit FOR SELECT TO authenticated USING (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.prevent_past_company_goal_changes()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF make_date(NEW.year, NEW.month, 1) < date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
     AND NOT (
       current_setting('eleve.retroactive_goal_edit', true) = 'on'
       AND public.is_admin((SELECT auth.uid()))
     ) THEN
    RAISE EXCEPTION 'Metas retroativas exigem autorização do gestor e justificativa.';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.prevent_past_monthly_goal_changes()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF make_date(NEW.year, NEW.month, 1) < date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
     AND NOT (
       current_setting('eleve.retroactive_goal_edit', true) = 'on'
       AND public.is_admin((SELECT auth.uid()))
     ) THEN
    RAISE EXCEPTION 'Metas retroativas exigem autorização do gestor e justificativa.';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.update_retroactive_goal(_company boolean, _broker_id uuid, _year integer, _month integer, _sales_target integer, _vgv_target numeric, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_before jsonb;
  v_after jsonb;
  v_scope text;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.is_admin((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Somente o gestor pode retificar metas históricas.';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR _month NOT BETWEEN 1 AND 12
     OR make_date(_year,_month,1) >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Esta ação é exclusiva para meses anteriores válidos.';
  END IF;
  IF _sales_target IS NULL OR _sales_target < 0 OR _vgv_target IS NULL OR _vgv_target < 0 THEN
    RAISE EXCEPTION 'Metas precisam ser valores não negativos.';
  END IF;
  IF length(trim(coalesce(_reason,''))) < 10 THEN
    RAISE EXCEPTION 'Informe uma justificativa com pelo menos 10 caracteres.';
  END IF;
  PERFORM set_config('eleve.retroactive_goal_edit', 'on', true);
  IF _company THEN
    v_scope := 'company';
    SELECT to_jsonb(c) INTO v_before FROM public.company_monthly_goals c
     WHERE c.year=_year AND c.month=_month FOR UPDATE;
    INSERT INTO public.company_monthly_goals (month,year,sales_target,vgv_target,captures_target,capture_value_target)
    VALUES (_month,_year,_sales_target,_vgv_target,0,0)
    ON CONFLICT (month,year) DO UPDATE
      SET sales_target=EXCLUDED.sales_target, vgv_target=EXCLUDED.vgv_target;
    SELECT to_jsonb(c) INTO v_after FROM public.company_monthly_goals c
     WHERE c.year=_year AND c.month=_month;
  ELSE
    v_scope := 'broker';
    IF _broker_id IS NULL THEN RAISE EXCEPTION 'Corretor obrigatório.'; END IF;
    SELECT to_jsonb(g) INTO v_before FROM public.monthly_goals g
     WHERE g.broker_id=_broker_id AND g.year=_year AND g.month=_month FOR UPDATE;
    INSERT INTO public.monthly_goals (broker_id,month,year,sales_target,vgv_target,captures_target,capture_value_target)
    VALUES (_broker_id,_month,_year,_sales_target,_vgv_target,0,0)
    ON CONFLICT (broker_id,month,year) DO UPDATE
      SET sales_target=EXCLUDED.sales_target, vgv_target=EXCLUDED.vgv_target;
    SELECT to_jsonb(g) INTO v_after FROM public.monthly_goals g
     WHERE g.broker_id=_broker_id AND g.year=_year AND g.month=_month;
  END IF;
  INSERT INTO public.goal_change_audit (scope,broker_id,goal_year,goal_month,previous_value,new_value,reason,actor)
  VALUES (v_scope,CASE WHEN _company THEN NULL ELSE _broker_id END,_year,_month,v_before,v_after,trim(_reason),(SELECT auth.uid()));
END;
$function$
;
DO $g$ BEGIN IF to_regprocedure('public.update_retroactive_goal(boolean,uuid,integer,integer,integer,numeric,text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_retroactive_goal(boolean,uuid,integer,integer,integer,numeric,text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_retroactive_goal(boolean,uuid,integer,integer,integer,numeric,text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_retroactive_goal(boolean,uuid,integer,integer,integer,numeric,text) TO authenticated'; END IF; END $g$;
