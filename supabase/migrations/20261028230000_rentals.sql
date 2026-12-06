-- Locações fechadas, separadas das vendas para não somar no VGV nem nos rankings de venda.
-- O acesso segue a página "Vendas" (page_key 'sales'): quem vê vendas vê locações, e cada corretor
-- só enxerga as locações em que é o responsável ou participa (captador, gerente ou parceiro).
CREATE TABLE IF NOT EXISTS public.rentals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  property_code text NOT NULL CHECK (length(btrim(property_code)) > 0),
  rent_value numeric(14,2) NOT NULL CHECK (rent_value >= 0),
  contract_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending_signature' CHECK (status IN ('signed','pending_signature','cancelled')),
  administration text CHECK (administration IN ('com','sem')),
  tenant_name text,
  commission_amount numeric(14,2) CHECK (commission_amount IS NULL OR commission_amount >= 0),
  partner_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  captor_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  manager_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  notes text,
  created_by uuid DEFAULT auth.uid(),
  source_system text,
  source_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS rentals_source_uidx ON public.rentals (source_system, source_id) WHERE source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS rentals_broker_date_idx ON public.rentals (broker_id, contract_date DESC);
CREATE INDEX IF NOT EXISTS rentals_partners_idx ON public.rentals USING gin (partner_broker_ids);
CREATE INDEX IF NOT EXISTS rentals_captors_idx ON public.rentals USING gin (captor_broker_ids);
CREATE INDEX IF NOT EXISTS rentals_managers_idx ON public.rentals USING gin (manager_broker_ids);

DROP TRIGGER IF EXISTS rentals_touch ON public.rentals;
CREATE TRIGGER rentals_touch BEFORE UPDATE ON public.rentals FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.rentals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rentals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rentals TO authenticated;
GRANT ALL ON public.rentals TO service_role;

DROP POLICY IF EXISTS eleve_admin_rentals ON public.rentals;
CREATE POLICY eleve_admin_rentals ON public.rentals FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS eleve_staff_rentals_read ON public.rentals;
CREATE POLICY eleve_staff_rentals_read ON public.rentals FOR SELECT TO authenticated
  USING (public.eleve_staff_can('sales', false));

DROP POLICY IF EXISTS eleve_staff_rentals_write ON public.rentals;
CREATE POLICY eleve_staff_rentals_write ON public.rentals FOR ALL TO authenticated
  USING (public.eleve_staff_can('sales', true)) WITH CHECK (public.eleve_staff_can('sales', true));

DROP POLICY IF EXISTS eleve_broker_rentals_read ON public.rentals;
CREATE POLICY eleve_broker_rentals_read ON public.rentals FOR SELECT TO authenticated
  USING (
    public.has_page_access('sales', false) AND (
      broker_id = public.current_broker_id()
      OR public.current_broker_id() = ANY(partner_broker_ids)
      OR public.current_broker_id() = ANY(captor_broker_ids)
      OR public.current_broker_id() = ANY(manager_broker_ids)
    )
  );
