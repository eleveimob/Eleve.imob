-- ELEVE: premiação opcional exclusiva do(s) corretor(es) vendedor(es).
-- A premiação é um valor adicional ao repasse do vendedor e não altera os percentuais da comissão.
-- Em venda Fifty, a premiação total é dividida igualmente entre os dois vendedores.
-- Captadores e gerente não participam da premiação.

-- =========================================================
-- 1. COLUNA DA PREMIAÇÃO
-- =========================================================

ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS seller_prize_amount numeric(14,2) NOT NULL DEFAULT 0;

ALTER TABLE public.financial_payments
  DROP CONSTRAINT IF EXISTS financial_payments_seller_prize_amount_check;

ALTER TABLE public.financial_payments
  ADD CONSTRAINT financial_payments_seller_prize_amount_check
  CHECK (seller_prize_amount >= 0);

-- A premiação pode, excepcionalmente, deixar o resultado da ELEVE negativo.
-- Por isso o resultado líquido não deve ter restrição artificial de >= 0.
ALTER TABLE public.financial_payments
  DROP CONSTRAINT IF EXISTS financial_payments_company_net_amount_check;

-- Auditoria também preserva a premiação original.
ALTER TABLE public.financial_payment_resets
  ADD COLUMN IF NOT EXISTS seller_prize_amount numeric(14,2) NOT NULL DEFAULT 0;

-- =========================================================
-- 2. RECRIA A GERAÇÃO DE AUTORIZAÇÃO COM PREMIAÇÃO
-- =========================================================

DROP FUNCTION IF EXISTS public.register_financial_payment(uuid, numeric, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.register_financial_payment(uuid, numeric, uuid, uuid, uuid, numeric);
DROP FUNCTION IF EXISTS public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid, numeric);

CREATE FUNCTION public.generate_financial_authorization(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid,
  _captor_broker_2_id uuid DEFAULT NULL,
  _seller_prize_amount numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_id uuid;
  seller_2_id uuid;
  commission_amount numeric(14,2);
  seller_pool numeric(14,2);
  captor_pool numeric(14,2);
  prize_total numeric(14,2);
  prize_value numeric(14,2) := 0;
  prize_value_2 numeric(14,2) := 0;
  seller_value numeric(14,2);
  seller_value_2 numeric(14,2) := 0;
  captor_value numeric(14,2);
  captor_value_2 numeric(14,2) := 0;
  manager_value numeric(14,2);
  company_value numeric(14,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode gerar autorizações de pagamento.';
  END IF;

  IF _commission_pct IS NULL OR _commission_pct <= 0 OR _commission_pct > 100 THEN
    RAISE EXCEPTION 'Informe um percentual de comissão válido.';
  END IF;

  IF _seller_prize_amount IS NULL OR _seller_prize_amount < 0 THEN
    RAISE EXCEPTION 'Informe um valor de premiação válido.';
  END IF;

  IF _captor_broker_id IS NULL OR _manager_broker_id IS NULL THEN
    RAISE EXCEPTION 'Captador e gerente são obrigatórios.';
  END IF;

  IF _captor_broker_2_id IS NOT NULL AND _captor_broker_2_id = _captor_broker_id THEN
    RAISE EXCEPTION 'No Fifty de captação, selecione dois captadores diferentes.';
  END IF;

  SELECT *
  INTO sale_row
  FROM public.sales
  WHERE id = _sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venda não encontrada.';
  END IF;

  IF sale_row.status::text <> 'signed' THEN
    RAISE EXCEPTION 'Somente vendas assinadas podem gerar autorização de pagamento.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.financial_payments WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Esta venda já possui uma autorização financeira registrada.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = sale_row.broker_id) THEN
    RAISE EXCEPTION 'Corretor vendedor não encontrado.';
  END IF;

  seller_2_id := CASE
    WHEN sale_row.is_fifty = true AND sale_row.fifty_broker_id IS NOT NULL
      THEN sale_row.fifty_broker_id
    ELSE NULL
  END;

  IF seller_2_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = seller_2_id) THEN
    RAISE EXCEPTION 'Segundo corretor vendedor do Fifty não encontrado.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _captor_broker_id) THEN
    RAISE EXCEPTION 'Captador não encontrado.';
  END IF;

  IF _captor_broker_2_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _captor_broker_2_id) THEN
    RAISE EXCEPTION 'Segundo captador do Fifty não encontrado.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _manager_broker_id) THEN
    RAISE EXCEPTION 'Gerente não encontrado.';
  END IF;

  commission_amount := round(sale_row.sale_value * (_commission_pct / 100), 2);
  seller_pool := round(commission_amount * 0.35, 2);
  captor_pool := round(commission_amount * 0.10, 2);
  manager_value := round(commission_amount * 0.05, 2);
  prize_total := round(_seller_prize_amount, 2);

  -- Comissão do(s) vendedor(es).
  IF seller_2_id IS NOT NULL THEN
    seller_value := round(seller_pool / 2, 2);
    seller_value_2 := seller_pool - seller_value;

    -- Premiação Fifty: metade para cada vendedor, preservando centavos no total.
    prize_value := round(prize_total / 2, 2);
    prize_value_2 := prize_total - prize_value;
  ELSE
    seller_value := seller_pool;
    prize_value := prize_total;
  END IF;

  -- O seller_amount armazenado representa o repasse total do vendedor:
  -- comissão + eventual premiação.
  seller_value := seller_value + prize_value;
  seller_value_2 := seller_value_2 + prize_value_2;

  -- Captação não participa da premiação.
  IF _captor_broker_2_id IS NOT NULL THEN
    captor_value := round(captor_pool / 2, 2);
    captor_value_2 := captor_pool - captor_value;
  ELSE
    captor_value := captor_pool;
  END IF;

  -- A premiação é um custo adicional do pagamento e reduz o resultado líquido.
  company_value := commission_amount
    - seller_value
    - seller_value_2
    - captor_value
    - captor_value_2
    - manager_value;

  INSERT INTO public.financial_payments (
    sale_id,
    brokerage_commission_pct,
    brokerage_commission_amount,
    seller_broker_id,
    seller_broker_2_id,
    captor_broker_id,
    captor_broker_2_id,
    manager_broker_id,
    seller_share_pct,
    captor_share_pct,
    manager_share_pct,
    seller_prize_amount,
    seller_amount,
    seller_amount_2,
    captor_amount,
    captor_amount_2,
    manager_amount,
    company_net_amount,
    payment_status,
    authorization_generated_at,
    authorization_generated_by,
    paid_at,
    paid_by
  ) VALUES (
    _sale_id,
    _commission_pct,
    commission_amount,
    sale_row.broker_id,
    seller_2_id,
    _captor_broker_id,
    _captor_broker_2_id,
    _manager_broker_id,
    35.00,
    10.00,
    5.00,
    prize_total,
    seller_value,
    seller_value_2,
    captor_value,
    captor_value_2,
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

CREATE FUNCTION public.register_financial_payment(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid,
  _captor_broker_2_id uuid DEFAULT NULL,
  _seller_prize_amount numeric DEFAULT 0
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
    _manager_broker_id,
    _captor_broker_2_id,
    _seller_prize_amount
  );
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid, numeric)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid, numeric)
TO authenticated, service_role'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.register_financial_payment(uuid, numeric, uuid, uuid, uuid, numeric)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.register_financial_payment(uuid, numeric, uuid, uuid, uuid, numeric)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 3. RESET PRESERVA A PREMIAÇÃO NA AUDITORIA
-- =========================================================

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
    RAISE EXCEPTION 'Apenas Arthur Barcellos pode desfazer um pagamento.';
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
    seller_broker_2_id,
    captor_broker_id,
    captor_broker_2_id,
    manager_broker_id,
    seller_share_pct,
    captor_share_pct,
    manager_share_pct,
    seller_prize_amount,
    seller_amount,
    seller_amount_2,
    captor_amount,
    captor_amount_2,
    manager_amount,
    company_net_amount,
    previous_authorization_generated_at,
    previous_paid_at,
    reset_at,
    reset_by
  ) VALUES (
    payment_row.id,
    sale_row.id,
    sale_row.property_code,
    sale_row.sale_date,
    sale_row.sale_value,
    payment_row.payment_status,
    payment_row.brokerage_commission_pct,
    payment_row.brokerage_commission_amount,
    payment_row.seller_broker_id,
    payment_row.seller_broker_2_id,
    payment_row.captor_broker_id,
    payment_row.captor_broker_2_id,
    payment_row.manager_broker_id,
    payment_row.seller_share_pct,
    payment_row.captor_share_pct,
    payment_row.manager_share_pct,
    payment_row.seller_prize_amount,
    payment_row.seller_amount,
    payment_row.seller_amount_2,
    payment_row.captor_amount,
    payment_row.captor_amount_2,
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

SELECT 'PREMIACAO DO VENDEDOR INSTALADA COM SUCESSO' AS resultado;
