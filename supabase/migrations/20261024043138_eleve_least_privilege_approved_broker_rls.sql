-- Permissões estritas para corretores aprovados sem conceder administração.
CREATE OR REPLACE FUNCTION public.eleve_approved_broker_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$
SELECT p.broker_id FROM public.profiles p
WHERE p.id=(SELECT auth.uid()) AND p.approved IS TRUE
  AND p.access_status='approved' AND p.assigned_role='broker'
  AND p.broker_id IS NOT NULL LIMIT 1
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_approved_broker_id()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_approved_broker_id() FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_approved_broker_id()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_approved_broker_id() TO authenticated'; END IF; END $g$;

CREATE POLICY eleve_broker_self_profile_read ON public.brokers
FOR SELECT TO authenticated
USING(id=(SELECT public.eleve_approved_broker_id()));

CREATE POLICY eleve_broker_own_sales_read ON public.sales
FOR SELECT TO authenticated
USING(broker_id=(SELECT public.eleve_approved_broker_id()) OR fifty_broker_id=(SELECT public.eleve_approved_broker_id()));

CREATE POLICY eleve_broker_own_captures_read ON public.property_captures
FOR SELECT TO authenticated
USING(broker_id=(SELECT public.eleve_approved_broker_id()) OR fifty_broker_id=(SELECT public.eleve_approved_broker_id()));

CREATE POLICY eleve_broker_own_proposals_read ON public.purchase_proposals
FOR SELECT TO authenticated
USING(broker_id=(SELECT public.eleve_approved_broker_id()) OR fifty_broker_id=(SELECT public.eleve_approved_broker_id()));

CREATE POLICY eleve_broker_own_proposals_create ON public.purchase_proposals
FOR INSERT TO authenticated
WITH CHECK(broker_id=(SELECT public.eleve_approved_broker_id())
           AND created_by=(SELECT auth.uid()) AND (is_fifty=false OR fifty_broker_id IS NOT NULL));

CREATE POLICY eleve_broker_own_monthly_goals ON public.monthly_goals
FOR SELECT TO authenticated
USING(broker_id=(SELECT public.eleve_approved_broker_id()));

CREATE POLICY eleve_broker_active_opportunities_read ON public.opportunities
FOR SELECT TO authenticated
USING(active IS TRUE AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

CREATE POLICY eleve_appointment_self_select ON public.appointments
FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_appointment_self_insert ON public.appointments
FOR INSERT TO authenticated WITH CHECK(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_appointment_self_update ON public.appointments
FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_appointment_self_delete ON public.appointments
FOR DELETE TO authenticated USING(user_id=(SELECT auth.uid()));

CREATE POLICY eleve_push_own_read ON public.push_subscriptions
FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_push_own_insert ON public.push_subscriptions
FOR INSERT TO authenticated WITH CHECK(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_push_own_update ON public.push_subscriptions
FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_push_own_delete ON public.push_subscriptions
FOR DELETE TO authenticated USING(user_id=(SELECT auth.uid()));

CREATE POLICY eleve_sale_ack_own_read ON public.sale_alert_acks
FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_sale_ack_own_insert ON public.sale_alert_acks
FOR INSERT TO authenticated WITH CHECK(user_id=(SELECT auth.uid()));
CREATE POLICY eleve_sale_ack_own_delete ON public.sale_alert_acks
FOR DELETE TO authenticated USING(user_id=(SELECT auth.uid()));

CREATE POLICY eleve_personal_expense_own ON public.personal_expenses
FOR ALL TO authenticated USING(created_by=(SELECT auth.uid()))
WITH CHECK(created_by=(SELECT auth.uid()));
CREATE POLICY eleve_personal_income_own ON public.personal_incomes
FOR ALL TO authenticated USING(created_by=(SELECT auth.uid()))
WITH CHECK(created_by=(SELECT auth.uid()));
