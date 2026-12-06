-- Corretor pode alterar apenas o status da própria proposta; continua sem DELETE.
CREATE POLICY eleve_broker_proposal_status_update
ON public.purchase_proposals FOR UPDATE TO authenticated
USING (
  public.has_page_access('proposals',false)
  AND broker_id = public.eleve_approved_broker_id()
)
WITH CHECK (
  public.has_page_access('proposals',false)
  AND broker_id = public.eleve_approved_broker_id()
);

CREATE OR REPLACE FUNCTION public.guard_broker_proposal_status_update()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF public.eleve_role() IN ('corretor','broker') THEN
    IF (to_jsonb(NEW) - 'status' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'updated_at') THEN
      RAISE EXCEPTION 'O corretor só pode alterar o status da proposta por esta operação.';
    END IF;
  END IF;
  IF NEW.status='aceita' AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.lead_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.lead_documents d
       WHERE d.lead_id = NEW.lead_id AND d.kind = 'owner_signed_proposal'
     ) THEN
    RAISE EXCEPTION 'Anexe a proposta assinada pelo proprietário ao lead antes de aceitar.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_broker_proposal_status_update ON public.purchase_proposals;
CREATE TRIGGER guard_broker_proposal_status_update
BEFORE UPDATE ON public.purchase_proposals
FOR EACH ROW EXECUTE FUNCTION public.guard_broker_proposal_status_update();

-- Histórico independente, sem expor propostas de outros corretores.
CREATE TABLE IF NOT EXISTS public.purchase_proposal_status_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposal_id uuid NOT NULL,
  broker_id uuid NOT NULL,
  previous_status text,
  new_status text NOT NULL,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.purchase_proposal_status_audit ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS proposal_status_audit_proposal_idx
ON public.purchase_proposal_status_audit(proposal_id,changed_at DESC);
CREATE POLICY purchase_proposal_status_audit_read
ON public.purchase_proposal_status_audit FOR SELECT TO authenticated
USING (
  public.is_admin((SELECT auth.uid()))
  OR public.eleve_staff_can('proposals',false)
  OR broker_id = public.eleve_approved_broker_id()
);
GRANT SELECT ON public.purchase_proposal_status_audit TO authenticated;

CREATE OR REPLACE FUNCTION public.audit_proposal_status_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.purchase_proposal_status_audit(
      proposal_id,broker_id,previous_status,new_status,changed_by
    ) VALUES (NEW.id,NEW.broker_id,OLD.status,NEW.status,(SELECT auth.uid()));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS audit_proposal_status_transition ON public.purchase_proposals;
CREATE TRIGGER audit_proposal_status_transition
AFTER UPDATE OF status ON public.purchase_proposals
FOR EACH ROW EXECUTE FUNCTION public.audit_proposal_status_transition();
DO $g$ BEGIN IF to_regprocedure('public.guard_broker_proposal_status_update()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.guard_broker_proposal_status_update() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.audit_proposal_status_transition()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.audit_proposal_status_transition() FROM PUBLIC,anon,authenticated'; END IF; END $g$;