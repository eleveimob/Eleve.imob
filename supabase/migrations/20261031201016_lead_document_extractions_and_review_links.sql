
-- One authoritative extraction/review per original lead document. No generated financial effects.
CREATE TABLE IF NOT EXISTS public.lead_document_extractions (
 document_id uuid PRIMARY KEY REFERENCES public.lead_documents(id) ON DELETE RESTRICT,
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
 target_type text NOT NULL CHECK(target_type IN ('sale_proposal','rental_proposal','sale_contract','rental_contract')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','failed','reviewed')),
 extracted_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
 evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
 warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
 error_message text,
 reviewed_fields jsonb,
 reviewed_by uuid REFERENCES auth.users(id),
 reviewed_at timestamptz,
 created_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lead_extractions_lead_idx ON public.lead_document_extractions(lead_id,status);
ALTER TABLE public.lead_document_extractions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_document_extractions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.lead_document_extractions TO authenticated;
DROP POLICY IF EXISTS lead_document_extractions_visible ON public.lead_document_extractions;
CREATE POLICY lead_document_extractions_visible ON public.lead_document_extractions FOR SELECT TO authenticated
 USING (EXISTS(SELECT 1 FROM public.leads l WHERE l.id=lead_id));
ALTER TABLE public.purchase_proposals ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.purchase_proposals ADD COLUMN IF NOT EXISTS lead_document_id uuid REFERENCES public.lead_documents(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS purchase_proposals_lead_document_unique ON public.purchase_proposals(lead_document_id) WHERE lead_document_id IS NOT NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS lead_document_id uuid REFERENCES public.lead_documents(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS sales_lead_document_unique ON public.sales(lead_document_id) WHERE lead_document_id IS NOT NULL;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS lead_document_id uuid REFERENCES public.lead_documents(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rentals_lead_document_unique ON public.rentals(lead_document_id) WHERE lead_document_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.lead_rental_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
 lead_document_id uuid NOT NULL UNIQUE REFERENCES public.lead_documents(id) ON DELETE RESTRICT,
 broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE RESTRICT,
 tenant_name text,
 property_code text,
 offered_rent_value numeric(14,2) CHECK(offered_rent_value IS NULL OR offered_rent_value > 0),
 payment_terms text,
 proposal_date date,
 status text NOT NULL DEFAULT 'formalizada' CHECK(status IN ('formalizada','aceita','contraproposta','caida')),
 reviewed_by uuid NOT NULL REFERENCES auth.users(id),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lead_rental_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_rental_proposals FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.lead_rental_proposals TO authenticated;
DROP POLICY IF EXISTS lead_rental_proposals_visible ON public.lead_rental_proposals;
CREATE POLICY lead_rental_proposals_visible ON public.lead_rental_proposals FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.leads l WHERE l.id=lead_id));
NOTIFY pgrst,'reload schema';
