-- Privacy boundary: management sees operational team data, never personal finances.
-- Every non-manager remains constrained to records where they are the responsible broker.

DROP POLICY IF EXISTS "eleve_admin_personal_expenses" ON public.personal_expenses;
DROP POLICY IF EXISTS "eleve_admin_personal_incomes" ON public.personal_incomes;

-- Explicit page grants complement row ownership for broker-facing data.
DROP POLICY IF EXISTS "eleve_broker_own_monthly_goals" ON public.monthly_goals;
CREATE POLICY "eleve_broker_own_monthly_goals" ON public.monthly_goals
FOR SELECT TO authenticated
USING (
  public.has_page_access('goals', false)
  AND broker_id = public.eleve_approved_broker_id()
);

DROP POLICY IF EXISTS "eleve_broker_own_captures_read" ON public.property_captures;
CREATE POLICY "eleve_broker_own_captures_read" ON public.property_captures
FOR SELECT TO authenticated
USING (
  public.has_page_access('captures', false)
  AND (
    broker_id = public.eleve_approved_broker_id()
    OR fifty_broker_id = public.eleve_approved_broker_id()
  )
);

DROP POLICY IF EXISTS "eleve_broker_own_proposals_read" ON public.purchase_proposals;
CREATE POLICY "eleve_broker_own_proposals_read" ON public.purchase_proposals
FOR SELECT TO authenticated
USING (
  public.has_page_access('proposals', false)
  AND (
    broker_id = public.eleve_approved_broker_id()
    OR fifty_broker_id = public.eleve_approved_broker_id()
  )
);

DROP POLICY IF EXISTS "eleve_broker_own_proposals_create" ON public.purchase_proposals;
CREATE POLICY "eleve_broker_own_proposals_create" ON public.purchase_proposals
FOR INSERT TO authenticated
WITH CHECK (
  public.has_page_access('proposals', true)
  AND broker_id = public.eleve_approved_broker_id()
  AND created_by = auth.uid()
  AND (is_fifty = false OR fifty_broker_id IS NOT NULL)
);

DROP POLICY IF EXISTS "eleve_broker_active_opportunities_read" ON public.opportunities;
CREATE POLICY "eleve_broker_active_opportunities_read" ON public.opportunities
FOR SELECT TO authenticated
USING (
  public.has_page_access('opportunities', false)
  AND active IS TRUE
  AND public.eleve_approved_broker_id() IS NOT NULL
);
