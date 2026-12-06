-- Políticas específicas para os cargos corporativos; nenhum acesso anon.
CREATE OR REPLACE FUNCTION public.eleve_staff_can(_page_key text,_manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT coalesce(public.has_page_access(_page_key,_manage)
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid())
   AND p.approved AND p.access_status='approved'
   AND p.assigned_role IN ('gerente','administrativo','juridico')),false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_staff_can(text,boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_staff_can(text,boolean) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_staff_can(text,boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_staff_can(text,boolean) TO authenticated'; END IF; END $g$;

DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='sales' AND policyname='eleve_staff_sales_read') THEN
 CREATE POLICY eleve_staff_sales_read ON public.sales
 FOR SELECT TO authenticated USING (public.eleve_staff_can('sales',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='sales' AND policyname='eleve_staff_sales_write') THEN
 CREATE POLICY eleve_staff_sales_write ON public.sales
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('sales',true))
 WITH CHECK (public.eleve_staff_can('sales',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='purchase_proposals' AND policyname='eleve_staff_purchase_proposals_read') THEN
 CREATE POLICY eleve_staff_purchase_proposals_read ON public.purchase_proposals
 FOR SELECT TO authenticated USING (public.eleve_staff_can('proposals',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='purchase_proposals' AND policyname='eleve_staff_purchase_proposals_write') THEN
 CREATE POLICY eleve_staff_purchase_proposals_write ON public.purchase_proposals
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('proposals',true))
 WITH CHECK (public.eleve_staff_can('proposals',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_captures' AND policyname='eleve_staff_property_captures_read') THEN
 CREATE POLICY eleve_staff_property_captures_read ON public.property_captures
 FOR SELECT TO authenticated USING (public.eleve_staff_can('captures',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_captures' AND policyname='eleve_staff_property_captures_write') THEN
 CREATE POLICY eleve_staff_property_captures_write ON public.property_captures
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('captures',true))
 WITH CHECK (public.eleve_staff_can('captures',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_authorization_links' AND policyname='eleve_staff_capture_authorization_links_read') THEN
 CREATE POLICY eleve_staff_capture_authorization_links_read ON public.capture_authorization_links
 FOR SELECT TO authenticated USING (public.eleve_staff_can('captures',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_authorization_links' AND policyname='eleve_staff_capture_authorization_links_write') THEN
 CREATE POLICY eleve_staff_capture_authorization_links_write ON public.capture_authorization_links
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('captures',true))
 WITH CHECK (public.eleve_staff_can('captures',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_authorization_submissions' AND policyname='eleve_staff_capture_authorization_submissions_read') THEN
 CREATE POLICY eleve_staff_capture_authorization_submissions_read ON public.capture_authorization_submissions
 FOR SELECT TO authenticated USING (public.eleve_staff_can('captures',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_authorization_submissions' AND policyname='eleve_staff_capture_authorization_submissions_write') THEN
 CREATE POLICY eleve_staff_capture_authorization_submissions_write ON public.capture_authorization_submissions
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('captures',true))
 WITH CHECK (public.eleve_staff_can('captures',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_owners' AND policyname='eleve_staff_capture_owners_read') THEN
 CREATE POLICY eleve_staff_capture_owners_read ON public.capture_owners
 FOR SELECT TO authenticated USING (public.eleve_staff_can('captures',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='capture_owners' AND policyname='eleve_staff_capture_owners_write') THEN
 CREATE POLICY eleve_staff_capture_owners_write ON public.capture_owners
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('captures',true))
 WITH CHECK (public.eleve_staff_can('captures',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='opportunities' AND policyname='eleve_staff_opportunities_read') THEN
 CREATE POLICY eleve_staff_opportunities_read ON public.opportunities
 FOR SELECT TO authenticated USING (public.eleve_staff_can('opportunities',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='opportunities' AND policyname='eleve_staff_opportunities_write') THEN
 CREATE POLICY eleve_staff_opportunities_write ON public.opportunities
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('opportunities',true))
 WITH CHECK (public.eleve_staff_can('opportunities',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='brokers' AND policyname='eleve_staff_brokers_read') THEN
 CREATE POLICY eleve_staff_brokers_read ON public.brokers
 FOR SELECT TO authenticated USING (public.eleve_staff_can('brokers',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='brokers' AND policyname='eleve_staff_brokers_write') THEN
 CREATE POLICY eleve_staff_brokers_write ON public.brokers
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('brokers',true))
 WITH CHECK (public.eleve_staff_can('brokers',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='monthly_goals' AND policyname='eleve_staff_monthly_goals_read') THEN
 CREATE POLICY eleve_staff_monthly_goals_read ON public.monthly_goals
 FOR SELECT TO authenticated USING (public.eleve_staff_can('goals',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='monthly_goals' AND policyname='eleve_staff_monthly_goals_write') THEN
 CREATE POLICY eleve_staff_monthly_goals_write ON public.monthly_goals
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('goals',true))
 WITH CHECK (public.eleve_staff_can('goals',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='company_monthly_goals' AND policyname='eleve_staff_company_monthly_goals_read') THEN
 CREATE POLICY eleve_staff_company_monthly_goals_read ON public.company_monthly_goals
 FOR SELECT TO authenticated USING (public.eleve_staff_can('goals',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='company_monthly_goals' AND policyname='eleve_staff_company_monthly_goals_write') THEN
 CREATE POLICY eleve_staff_company_monthly_goals_write ON public.company_monthly_goals
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('goals',true))
 WITH CHECK (public.eleve_staff_can('goals',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='generated_contracts' AND policyname='eleve_staff_generated_contracts_read') THEN
 CREATE POLICY eleve_staff_generated_contracts_read ON public.generated_contracts
 FOR SELECT TO authenticated USING (public.eleve_staff_can('contracts',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='generated_contracts' AND policyname='eleve_staff_generated_contracts_write') THEN
 CREATE POLICY eleve_staff_generated_contracts_write ON public.generated_contracts
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('contracts',true))
 WITH CHECK (public.eleve_staff_can('contracts',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='document_files' AND policyname='eleve_staff_document_files_read') THEN
 CREATE POLICY eleve_staff_document_files_read ON public.document_files
 FOR SELECT TO authenticated USING (public.eleve_staff_can('documents',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='document_files' AND policyname='eleve_staff_document_files_write') THEN
 CREATE POLICY eleve_staff_document_files_write ON public.document_files
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('documents',true))
 WITH CHECK (public.eleve_staff_can('documents',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_expenses' AND policyname='eleve_staff_financial_expenses_read') THEN
 CREATE POLICY eleve_staff_financial_expenses_read ON public.financial_expenses
 FOR SELECT TO authenticated USING (public.eleve_staff_can('financial',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_expenses' AND policyname='eleve_staff_financial_expenses_write') THEN
 CREATE POLICY eleve_staff_financial_expenses_write ON public.financial_expenses
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('financial',true))
 WITH CHECK (public.eleve_staff_can('financial',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_payments' AND policyname='eleve_staff_financial_payments_read') THEN
 CREATE POLICY eleve_staff_financial_payments_read ON public.financial_payments
 FOR SELECT TO authenticated USING (public.eleve_staff_can('financial',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_payments' AND policyname='eleve_staff_financial_payments_write') THEN
 CREATE POLICY eleve_staff_financial_payments_write ON public.financial_payments
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('financial',true))
 WITH CHECK (public.eleve_staff_can('financial',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_payment_resets' AND policyname='eleve_staff_financial_payment_resets_read') THEN
 CREATE POLICY eleve_staff_financial_payment_resets_read ON public.financial_payment_resets
 FOR SELECT TO authenticated USING (public.eleve_staff_can('financial',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='financial_payment_resets' AND policyname='eleve_staff_financial_payment_resets_write') THEN
 CREATE POLICY eleve_staff_financial_payment_resets_write ON public.financial_payment_resets
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('financial',true))
 WITH CHECK (public.eleve_staff_can('financial',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='useful_links' AND policyname='eleve_staff_useful_links_read') THEN
 CREATE POLICY eleve_staff_useful_links_read ON public.useful_links
 FOR SELECT TO authenticated USING (public.eleve_staff_can('useful_links',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='useful_links' AND policyname='eleve_staff_useful_links_write') THEN
 CREATE POLICY eleve_staff_useful_links_write ON public.useful_links
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('useful_links',true))
 WITH CHECK (public.eleve_staff_can('useful_links',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='company_rules' AND policyname='eleve_staff_company_rules_read') THEN
 CREATE POLICY eleve_staff_company_rules_read ON public.company_rules
 FOR SELECT TO authenticated USING (public.eleve_staff_can('institutional',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='company_rules' AND policyname='eleve_staff_company_rules_write') THEN
 CREATE POLICY eleve_staff_company_rules_write ON public.company_rules
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('institutional',true))
 WITH CHECK (public.eleve_staff_can('institutional',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='meeting_agendas' AND policyname='eleve_staff_meeting_agendas_read') THEN
 CREATE POLICY eleve_staff_meeting_agendas_read ON public.meeting_agendas
 FOR SELECT TO authenticated USING (public.eleve_staff_can('institutional',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='meeting_agendas' AND policyname='eleve_staff_meeting_agendas_write') THEN
 CREATE POLICY eleve_staff_meeting_agendas_write ON public.meeting_agendas
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('institutional',true))
 WITH CHECK (public.eleve_staff_can('institutional',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='meeting_agenda_items' AND policyname='eleve_staff_meeting_agenda_items_read') THEN
 CREATE POLICY eleve_staff_meeting_agenda_items_read ON public.meeting_agenda_items
 FOR SELECT TO authenticated USING (public.eleve_staff_can('institutional',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='meeting_agenda_items' AND policyname='eleve_staff_meeting_agenda_items_write') THEN
 CREATE POLICY eleve_staff_meeting_agenda_items_write ON public.meeting_agenda_items
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('institutional',true))
 WITH CHECK (public.eleve_staff_can('institutional',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_searches' AND policyname='eleve_staff_assisted_property_searches_read') THEN
 CREATE POLICY eleve_staff_assisted_property_searches_read ON public.assisted_property_searches
 FOR SELECT TO authenticated USING (public.eleve_staff_can('property_search',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_searches' AND policyname='eleve_staff_assisted_property_searches_write') THEN
 CREATE POLICY eleve_staff_assisted_property_searches_write ON public.assisted_property_searches
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('property_search',true))
 WITH CHECK (public.eleve_staff_can('property_search',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_search_results' AND policyname='eleve_staff_assisted_property_search_results_read') THEN
 CREATE POLICY eleve_staff_assisted_property_search_results_read ON public.assisted_property_search_results
 FOR SELECT TO authenticated USING (public.eleve_staff_can('property_search',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_search_results' AND policyname='eleve_staff_assisted_property_search_results_write') THEN
 CREATE POLICY eleve_staff_assisted_property_search_results_write ON public.assisted_property_search_results
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('property_search',true))
 WITH CHECK (public.eleve_staff_can('property_search',true));
 END IF;
END $policy$;
DO $policy$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_search_source_runs' AND policyname='eleve_staff_assisted_property_search_source_runs_read') THEN
 CREATE POLICY eleve_staff_assisted_property_search_source_runs_read ON public.assisted_property_search_source_runs
 FOR SELECT TO authenticated USING (public.eleve_staff_can('property_search',false));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assisted_property_search_source_runs' AND policyname='eleve_staff_assisted_property_search_source_runs_write') THEN
 CREATE POLICY eleve_staff_assisted_property_search_source_runs_write ON public.assisted_property_search_source_runs
 FOR ALL TO authenticated
 USING (public.eleve_staff_can('property_search',true))
 WITH CHECK (public.eleve_staff_can('property_search',true));
 END IF;
END $policy$;
-- Stored document objects do not inherit RLS from their metadata table.
-- Provide only approved staff access for documents whose module permits it.
DROP POLICY IF EXISTS eleve_staff_documents_read ON storage.objects;
CREATE POLICY eleve_staff_documents_read ON storage.objects FOR SELECT TO authenticated
USING(
 (bucket_id='eleve-documents' AND public.eleve_staff_can('documents',false))
 OR (bucket_id='sale-contracts' AND public.eleve_staff_can('contracts',false))
 OR (bucket_id='capture-authorizations' AND public.eleve_staff_can('captures',false))
);
DROP POLICY IF EXISTS eleve_staff_documents_create ON storage.objects;
CREATE POLICY eleve_staff_documents_create ON storage.objects FOR INSERT TO authenticated
WITH CHECK(
 (bucket_id='eleve-documents' AND public.eleve_staff_can('documents',true))
 OR (bucket_id='sale-contracts' AND public.eleve_staff_can('contracts',true))
 OR (bucket_id='capture-authorizations' AND public.eleve_staff_can('captures',true))
);
DROP POLICY IF EXISTS eleve_staff_documents_update ON storage.objects;
CREATE POLICY eleve_staff_documents_update ON storage.objects FOR UPDATE TO authenticated
USING(
 (bucket_id='eleve-documents' AND public.eleve_staff_can('documents',true))
 OR (bucket_id='sale-contracts' AND public.eleve_staff_can('contracts',true))
 OR (bucket_id='capture-authorizations' AND public.eleve_staff_can('captures',true))
)
WITH CHECK(
 (bucket_id='eleve-documents' AND public.eleve_staff_can('documents',true))
 OR (bucket_id='sale-contracts' AND public.eleve_staff_can('contracts',true))
 OR (bucket_id='capture-authorizations' AND public.eleve_staff_can('captures',true))
);
