-- ELEVE: relatório financeiro completo + desfazer/resetar pagamento com auditoria.
-- Esta migration deve ser executada depois do módulo financeiro e do fluxo de autorização.

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    lower(trim(coalesce(auth.jwt()->>'email', ''))) = 'arthur.barcellos@live.com'
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = _user_id
        AND ur.role::text IN ('admin', 'manager')
    );
$$;

CREATE TABLE IF NOT EXISTS public.financial_payment_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_payment_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  property_code text NOT NULL,
  sale_date date NOT NULL,
  sale_value numeric(14,2) NOT NULL CHECK (sale_value >= 0),
  previous_payment_status text NOT NULL,
  brokerage_commission_pct numeric(6,3) NOT NULL,
  brokerage_commission_amount numeric(14,2) NOT NULL,
  seller_broker_id uuid NOT NULL,
  captor_broker_id uuid NOT NULL,
  manager_broker_id uuid NOT NULL,
  seller_share_pct numeric(5,2) NOT NULL,
  captor_share_pct numeric(5,2) NOT NULL,
  manager_share_pct numeric(5,2) NOT NULL,
  seller_amount numeric(14,2) NOT NULL,
  captor_amount numeric(14,2) NOT NULL,
  manager_amount numeric(14,2) NOT NULL,
  company_net_amount numeric(14,2) NOT NULL,
  previous_authorization_generated_at timestamptz,
  previous_paid_at timestamptz,
  reset_at timestamptz NOT NULL DEFAULT now(),
  reset_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_payment_resets_previous_status_check
    CHECK (previous_payment_status IN ('authorization_generated', 'paid'))
);

CREATE INDEX IF NOT EXISTS financial_payment_resets_sale_idx
  ON public.financial_payment_resets(sale_id, reset_at DESC);

CREATE INDEX IF NOT EXISTS financial_payment_resets_sale_date_idx
  ON public.financial_payment_resets(sale_date, reset_at DESC);

CREATE INDEX IF NOT EXISTS financial_payment_resets_reset_at_idx
  ON public.financial_payment_resets(reset_at DESC);

ALTER TABLE public.financial_payment_resets ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.financial_payment_resets TO authenticated;
GRANT ALL ON public.financial_payment_resets TO service_role;

DROP POLICY IF EXISTS "financial reset audit manager read" ON public.financial_payment_resets;
CREATE POLICY "financial reset audit manager read"
ON public.financial_payment_resets
FOR SELECT
TO authenticated
USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.reset_financial_payment(
  _sale_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_row public.financial_payments%ROWTYPE;
  reset_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas o gestor pode desfazer um pagamento.';
  END IF;

  SELECT * INTO sale_row
  FROM public.sales
  WHERE id = _sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venda não encontrada.';
  END IF;

  SELECT * INTO payment_row
  FROM public.financial_payments
  WHERE sale_id = _sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta venda já está pendente e não possui pagamento ou autorização para desfazer.';
  END IF;

  INSERT INTO public.financial_payment_resets (
    original_payment_id,
    sale_id,
    property_code,
    sale_date,
    sale_value,
    previous_payment_status,
    brokerage_commission_pct,
    brokerage_commission_amount,
    seller_broker_id,
    captor_broker_id,
    manager_broker_id,
    seller_share_pct,
    captor_share_pct,
    manager_share_pct,
    seller_amount,
    captor_amount,
    manager_amount,
    company_net_amount,
    previous_authorization_generated_at,
    previous_paid_at,
    reset_at,
    reset_by
  )
  VALUES (
    payment_row.id,
    sale_row.id,
    sale_row.property_code,
    sale_row.sale_date,
    sale_row.sale_value,
    payment_row.payment_status,
    payment_row.brokerage_commission_pct,
    payment_row.brokerage_commission_amount,
    payment_row.seller_broker_id,
    payment_row.captor_broker_id,
    payment_row.manager_broker_id,
    payment_row.seller_share_pct,
    payment_row.captor_share_pct,
    payment_row.manager_share_pct,
    payment_row.seller_amount,
    payment_row.captor_amount,
    payment_row.manager_amount,
    payment_row.company_net_amount,
    payment_row.authorization_generated_at,
    payment_row.paid_at,
    now(),
    auth.uid()
  )
  RETURNING id INTO reset_id;

  DELETE FROM public.financial_payments
  WHERE id = payment_row.id;

  RETURN reset_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.reset_financial_payment(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.reset_financial_payment(uuid)
TO authenticated, service_role'; END IF; END $g$;

SELECT 'RELATORIO FINANCEIRO E RESET COM AUDITORIA INSTALADOS COM SUCESSO' AS resultado;
