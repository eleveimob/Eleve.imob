CREATE OR REPLACE FUNCTION public.eleve_approved_broker_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$
 SELECT p.broker_id FROM public.profiles p WHERE p.id=(SELECT auth.uid())
  AND p.approved IS TRUE AND p.access_status='approved'
  AND p.assigned_role IN ('corretor','broker')
  AND p.broker_id IS NOT NULL LIMIT 1
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_approved_broker_id()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_approved_broker_id() FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_approved_broker_id()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_approved_broker_id() TO authenticated'; END IF; END $g$;
CREATE OR REPLACE FUNCTION public.eleve_is_approved_staff(_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT coalesce(EXISTS(
 SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid())
 AND p.approved IS TRUE AND p.access_status='approved'
 AND p.assigned_role=ANY(_roles)),false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_is_approved_staff(text[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_is_approved_staff(text[]) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_is_approved_staff(text[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_is_approved_staff(text[]) TO authenticated'; END IF; END $g$;
-- Os perfis com cargo empresarial aprovado podem usar apenas os módulos necessários.
DROP POLICY IF EXISTS eleve_staff_sales ON public.sales;
CREATE POLICY eleve_staff_sales ON public.sales FOR ALL TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo']))
 WITH CHECK(public.eleve_is_approved_staff(ARRAY['gerente','administrativo']));
DROP POLICY IF EXISTS eleve_staff_brokers_read ON public.brokers;
CREATE POLICY eleve_staff_brokers_read ON public.brokers FOR SELECT TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo']));
DROP POLICY IF EXISTS eleve_staff_proposals ON public.purchase_proposals;
CREATE POLICY eleve_staff_proposals ON public.purchase_proposals FOR ALL TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo','juridico']))
 WITH CHECK(public.eleve_is_approved_staff(ARRAY['gerente','administrativo','juridico']));
DROP POLICY IF EXISTS eleve_staff_contracts_read ON public.document_files;
CREATE POLICY eleve_staff_contracts_read ON public.document_files FOR SELECT TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo','juridico']));
DROP POLICY IF EXISTS eleve_staff_capture_read ON public.property_captures;
CREATE POLICY eleve_staff_capture_read ON public.property_captures FOR SELECT TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo','juridico']));
DROP POLICY IF EXISTS eleve_staff_financial ON public.financial_expenses;
CREATE POLICY eleve_staff_financial ON public.financial_expenses FOR ALL TO authenticated
 USING(public.eleve_is_approved_staff(ARRAY['gerente','administrativo']))
 WITH CHECK(public.eleve_is_approved_staff(ARRAY['gerente','administrativo']));
