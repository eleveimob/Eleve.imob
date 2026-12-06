-- ELEVE: fluxo financeiro em duas etapas.
-- 1) Geração da autorização de pagamento.
-- 2) Autorização efetiva do pagamento e emissão dos comprovantes individuais.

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

CREATE TABLE IF NOT EXISTS public.financial_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL UNIQUE REFERENCES public.sales(id) ON DELETE RESTRICT,
  brokerage_commission_pct numeric(6,3) NOT NULL CHECK (brokerage_commission_pct > 0 AND brokerage_commission_pct <= 100),
  brokerage_commission_amount numeric(14,2) NOT NULL CHECK (brokerage_commission_amount >= 0),
  seller_broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE RESTRICT,
  captor_broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE RESTRICT,
  manager_broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE RESTRICT,
  seller_share_pct numeric(5,2) NOT NULL DEFAULT 35.00,
  captor_share_pct numeric(5,2) NOT NULL DEFAULT 10.00,
  manager_share_pct numeric(5,2) NOT NULL DEFAULT 5.00,
  seller_amount numeric(14,2) NOT NULL CHECK (seller_amount >= 0),
  captor_amount numeric(14,2) NOT NULL CHECK (captor_amount >= 0),
  manager_amount numeric(14,2) NOT NULL CHECK (manager_amount >= 0),
  company_net_amount numeric(14,2) NOT NULL CHECK (company_net_amount >= 0),
  payment_status text NOT NULL DEFAULT 'authorization_generated',
  authorization_generated_at timestamptz NOT NULL DEFAULT now(),
  authorization_generated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at timestamptz,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS payment_status text,
  ADD COLUMN IF NOT EXISTS authorization_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS authorization_generated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.financial_payments
  ALTER COLUMN paid_at DROP NOT NULL,
  ALTER COLUMN paid_at DROP DEFAULT;

UPDATE public.financial_payments
SET payment_status = CASE
  WHEN paid_at IS NOT NULL THEN 'paid'
  ELSE 'authorization_generated'
END
WHERE payment_status IS NULL
   OR payment_status NOT IN ('authorization_generated', 'paid');

UPDATE public.financial_payments
SET authorization_generated_at = COALESCE(authorization_generated_at, created_at),
    authorization_generated_by = COALESCE(authorization_generated_by, paid_by)
WHERE authorization_generated_at IS NULL;

ALTER TABLE public.financial_payments
  ALTER COLUMN payment_status SET DEFAULT 'authorization_generated',
  ALTER COLUMN payment_status SET NOT NULL,
  ALTER COLUMN authorization_generated_at SET DEFAULT now(),
  ALTER COLUMN authorization_generated_at SET NOT NULL;

ALTER TABLE public.financial_payments
  DROP CONSTRAINT IF EXISTS financial_payments_payment_status_check;

ALTER TABLE public.financial_payments
  ADD CONSTRAINT financial_payments_payment_status_check
  CHECK (payment_status IN ('authorization_generated', 'paid'));

CREATE INDEX IF NOT EXISTS financial_payments_status_idx
  ON public.financial_payments(payment_status, created_at DESC);

ALTER TABLE public.financial_payments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.financial_payments
TO authenticated;

GRANT ALL
ON public.financial_payments
TO service_role;

DROP POLICY IF EXISTS "financial manager read" ON public.financial_payments;
CREATE POLICY "financial manager read"
ON public.financial_payments
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "financial manager write" ON public.financial_payments;
CREATE POLICY "financial manager write"
ON public.financial_payments
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.generate_financial_authorization(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_id uuid;
  commission_amount numeric(14,2);
  seller_value numeric(14,2);
  captor_value numeric(14,2);
  manager_value numeric(14,2);
  company_value numeric(14,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas o gestor pode gerar autorizações de pagamento.';
  END IF;

  IF _commission_pct IS NULL OR _commission_pct <= 0 OR _commission_pct > 100 THEN
    RAISE EXCEPTION 'Informe um percentual de comissão válido.';
  END IF;

  IF _captor_broker_id IS NULL OR _manager_broker_id IS NULL THEN
    RAISE EXCEPTION 'Captador e gerente são obrigatórios.';
  END IF;

  SELECT * INTO sale_row
  FROM public.sales
  WHERE id = _sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venda não encontrada.';
  END IF;

  IF sale_row.status::text <> 'signed' THEN
    RAISE EXCEPTION 'Somente vendas assinadas podem gerar autorização de pagamento.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.financial_payments
    WHERE sale_id = _sale_id
  ) THEN
    RAISE EXCEPTION 'Esta venda já possui uma autorização financeira registrada.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _captor_broker_id) THEN
    RAISE EXCEPTION 'Captador não encontrado.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _manager_broker_id) THEN
    RAISE EXCEPTION 'Gerente não encontrado.';
  END IF;

  commission_amount := round(sale_row.sale_value * (_commission_pct / 100), 2);
  seller_value := round(commission_amount * 0.35, 2);
  captor_value := round(commission_amount * 0.10, 2);
  manager_value := round(commission_amount * 0.05, 2);
  company_value := commission_amount - seller_value - captor_value - manager_value;

  INSERT INTO public.financial_payments (
    sale_id,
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
    payment_status,
    authorization_generated_at,
    authorization_generated_by,
    paid_at,
    paid_by
  )
  VALUES (
    _sale_id,
    _commission_pct,
    commission_amount,
    sale_row.broker_id,
    _captor_broker_id,
    _manager_broker_id,
    35.00,
    10.00,
    5.00,
    seller_value,
    captor_value,
    manager_value,
    company_value,
    'authorization_generated',
    now(),
    auth.uid(),
    NULL,
    NULL
  )
  RETURNING id INTO payment_id;

  RETURN payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.authorize_financial_payment(
  _sale_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  payment_row public.financial_payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas o gestor pode autorizar pagamentos.';
  END IF;

  SELECT * INTO payment_row
  FROM public.financial_payments
  WHERE sale_id = _sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gere a autorização de pagamento antes de autorizar o pagamento.';
  END IF;

  IF payment_row.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Esta venda já está marcada como paga.';
  END IF;

  UPDATE public.financial_payments
  SET payment_status = 'paid',
      paid_at = now(),
      paid_by = auth.uid(),
      updated_at = now()
  WHERE id = payment_row.id;

  RETURN payment_row.id;
END;
$$;

-- Mantém compatibilidade com clientes antigos em cache: a função antiga passa
-- a gerar apenas a autorização, e nunca marca uma venda como paga diretamente.
CREATE OR REPLACE FUNCTION public.register_financial_payment(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.generate_financial_authorization(
    _sale_id,
    _commission_pct,
    _captor_broker_id,
    _manager_broker_id
  );
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.generate_financial_authorization(uuid, numeric, uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.generate_financial_authorization(uuid, numeric, uuid, uuid)
TO authenticated, service_role'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.authorize_financial_payment(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.authorize_financial_payment(uuid)
TO authenticated, service_role'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.register_financial_payment(uuid, numeric, uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.register_financial_payment(uuid, numeric, uuid, uuid)
TO authenticated, service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS financial_payments_touch
ON public.financial_payments;

CREATE TRIGGER financial_payments_touch
BEFORE UPDATE
ON public.financial_payments
FOR EACH ROW
EXECUTE FUNCTION public.touch_updated_at();

SELECT 'FLUXO DE AUTORIZACAO FINANCEIRA INSTALADO COM SUCESSO' AS resultado;
