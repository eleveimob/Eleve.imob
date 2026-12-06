ALTER TABLE public.purchase_proposals
  ADD COLUMN IF NOT EXISTS manager_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];
CREATE INDEX IF NOT EXISTS idx_proposals_manager_ids ON public.purchase_proposals USING gin(manager_broker_ids);
CREATE POLICY eleve_proposal_assigned_manager_read ON public.purchase_proposals FOR SELECT TO authenticated
USING (
  public.has_page_access('proposals',false) AND
  public.current_broker_id() = ANY(manager_broker_ids)
);
-- Uma proposta e uma venda compartilham o código do imóvel, mas continuam registros separados.
-- Gestor e gerente fazem a vinculação explicitamente: nenhuma proposta é reatribuída em massa.
