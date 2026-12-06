-- ELEVE: Fifty de vendas e captações com reflexos em ranking, metas e financeiro.
-- Uma venda Fifty credita 0,5 venda + 50% do VGV para cada vendedor.
-- Uma captação Fifty credita 0,5 captação + 50% do valor para cada captador.
-- No financeiro, o pool de 35% dos vendedores vira 17,5% + 17,5%.
-- O pool de 10% dos captadores vira 5% + 5%.

-- =========================================================
-- 1. AUTORIDADE ÚNICA: SOMENTE ARTHUR
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = _user_id
      AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_broker_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.broker_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.approved = true
    AND coalesce(p.access_status, 'approved') = 'approved'
  LIMIT 1;
$$;

-- =========================================================
-- 2. FIFTY EM VENDAS
-- =========================================================

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS is_fifty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fifty_broker_id uuid REFERENCES public.brokers(id) ON DELETE RESTRICT;

UPDATE public.sales
SET is_fifty = false,
    fifty_broker_id = NULL
WHERE is_fifty IS NULL;

ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_fifty_valid_check;

ALTER TABLE public.sales
  ADD CONSTRAINT sales_fifty_valid_check
  CHECK (
    (is_fifty = false AND fifty_broker_id IS NULL)
    OR
    (is_fifty = true AND fifty_broker_id IS NOT NULL AND fifty_broker_id <> broker_id)
  );

CREATE INDEX IF NOT EXISTS sales_fifty_broker_idx
  ON public.sales(fifty_broker_id, sale_date DESC)
  WHERE fifty_broker_id IS NOT NULL;

-- =========================================================
-- 3. FIFTY EM CAPTAÇÕES
-- =========================================================

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS is_fifty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fifty_broker_id uuid REFERENCES public.brokers(id) ON DELETE RESTRICT;

UPDATE public.property_captures
SET is_fifty = false,
    fifty_broker_id = NULL
WHERE is_fifty IS NULL;

ALTER TABLE public.property_captures
  DROP CONSTRAINT IF EXISTS property_captures_fifty_valid_check;

ALTER TABLE public.property_captures
  ADD CONSTRAINT property_captures_fifty_valid_check
  CHECK (
    (is_fifty = false AND fifty_broker_id IS NULL)
    OR
    (is_fifty = true AND fifty_broker_id IS NOT NULL AND fifty_broker_id <> broker_id)
  );

CREATE INDEX IF NOT EXISTS property_captures_fifty_broker_idx
  ON public.property_captures(fifty_broker_id, captured_at DESC)
  WHERE fifty_broker_id IS NOT NULL;

-- =========================================================
-- 4. PRIVACIDADE: CORRETOR PARTICIPANTE VÊ A PRÓPRIA OPERAÇÃO
-- =========================================================

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales arthur read or own" ON public.sales;
DROP POLICY IF EXISTS "sales manager or own broker read" ON public.sales;
DROP POLICY IF EXISTS "sales read" ON public.sales;

CREATE POLICY "sales arthur read or own"
ON public.sales
FOR SELECT
TO authenticated
USING (
  public.is_admin()
  OR broker_id = public.current_broker_id()
  OR (is_fifty = true AND fifty_broker_id = public.current_broker_id())
);

ALTER TABLE public.property_captures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "captures strict read" ON public.property_captures;
DROP POLICY IF EXISTS "captures manager or own broker read" ON public.property_captures;
DROP POLICY IF EXISTS "captures read approved" ON public.property_captures;

CREATE POLICY "captures strict read"
ON public.property_captures
FOR SELECT
TO authenticated
USING (
  public.is_admin()
  OR broker_id = public.current_broker_id()
  OR (is_fifty = true AND fifty_broker_id = public.current_broker_id())
);

-- Escrita continua exclusiva do Arthur pelas políticas já existentes.

-- =========================================================
-- 5. COLUNAS FINANCEIRAS PARA SEGUNDO VENDEDOR/CAPTADOR
-- =========================================================

ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS seller_broker_2_id uuid REFERENCES public.brokers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS captor_broker_2_id uuid REFERENCES public.brokers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS seller_amount_2 numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS captor_amount_2 numeric(14,2) NOT NULL DEFAULT 0;

ALTER TABLE public.financial_payments
  DROP CONSTRAINT IF EXISTS financial_payments_seller_amount_2_check,
  DROP CONSTRAINT IF EXISTS financial_payments_captor_amount_2_check,
  DROP CONSTRAINT IF EXISTS financial_payments_secondary_seller_check,
  DROP CONSTRAINT IF EXISTS financial_payments_secondary_captor_check;

ALTER TABLE public.financial_payments
  ADD CONSTRAINT financial_payments_seller_amount_2_check CHECK (seller_amount_2 >= 0),
  ADD CONSTRAINT financial_payments_captor_amount_2_check CHECK (captor_amount_2 >= 0),
  ADD CONSTRAINT financial_payments_secondary_seller_check CHECK (seller_broker_2_id IS NULL OR seller_broker_2_id <> seller_broker_id),
  ADD CONSTRAINT financial_payments_secondary_captor_check CHECK (captor_broker_2_id IS NULL OR captor_broker_2_id <> captor_broker_id);

CREATE INDEX IF NOT EXISTS financial_payments_seller_2_idx
  ON public.financial_payments(seller_broker_2_id)
  WHERE seller_broker_2_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS financial_payments_captor_2_idx
  ON public.financial_payments(captor_broker_2_id)
  WHERE captor_broker_2_id IS NOT NULL;

-- =========================================================
-- 6. AUDITORIA DO RESET TAMBÉM PRESERVA O FIFTY
-- =========================================================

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
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.financial_payment_resets
  ADD COLUMN IF NOT EXISTS seller_broker_2_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS captor_broker_2_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS seller_amount_2 numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS captor_amount_2 numeric(14,2) NOT NULL DEFAULT 0;

-- =========================================================
-- 7. GERAÇÃO DA AUTORIZAÇÃO FINANCEIRA COM FIFTY
-- =========================================================

DROP FUNCTION IF EXISTS public.register_financial_payment(uuid, numeric, uuid, uuid);
DROP FUNCTION IF EXISTS public.register_financial_payment(uuid, numeric, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.generate_financial_authorization(uuid, numeric, uuid, uuid);
DROP FUNCTION IF EXISTS public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid);

CREATE FUNCTION public.generate_financial_authorization(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid,
  _captor_broker_2_id uuid DEFAULT NULL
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

  IF seller_2_id IS NOT NULL THEN
    seller_value := round(seller_pool / 2, 2);
    seller_value_2 := seller_pool - seller_value;
  ELSE
    seller_value := seller_pool;
  END IF;

  IF _captor_broker_2_id IS NOT NULL THEN
    captor_value := round(captor_pool / 2, 2);
    captor_value_2 := captor_pool - captor_value;
  ELSE
    captor_value := captor_pool;
  END IF;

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
  _captor_broker_2_id uuid DEFAULT NULL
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
    _captor_broker_2_id
  );
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid)
TO authenticated, service_role'; END IF; END $g$;

DO $g$ BEGIN IF to_regprocedure('public.register_financial_payment(uuid, numeric, uuid, uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.register_financial_payment(uuid, numeric, uuid, uuid, uuid)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 8. RESET FINANCEIRO PRESERVANDO TODOS OS PARTICIPANTES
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
  ) RETURNING id INTO reset_id;

  DELETE FROM public.financial_payments
  WHERE id = payment_row.id;

  RETURN reset_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.reset_financial_payment(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.reset_financial_payment(uuid)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 9. FINANCEIRO PRIVADO DO CORRETOR COM FIFTY
-- =========================================================

DROP FUNCTION IF EXISTS public.my_financial_results(integer, integer);

CREATE FUNCTION public.my_financial_results(
  _year integer,
  _month integer DEFAULT NULL
)
RETURNS TABLE(
  payment_id uuid,
  sale_id uuid,
  property_code text,
  sale_date date,
  payment_status text,
  paid_at timestamptz,
  roles text[],
  own_amount numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT public.current_broker_id() AS broker_id
  )
  SELECT
    fp.id AS payment_id,
    s.id AS sale_id,
    s.property_code,
    s.sale_date,
    fp.payment_status,
    fp.paid_at,
    array_remove(ARRAY[
      CASE
        WHEN fp.seller_broker_id = me.broker_id
          THEN CASE WHEN fp.seller_broker_2_id IS NOT NULL THEN 'Corretor vendedor · Fifty' ELSE 'Corretor vendedor' END
      END,
      CASE
        WHEN fp.seller_broker_2_id = me.broker_id THEN 'Corretor vendedor · Fifty'
      END,
      CASE
        WHEN fp.captor_broker_id = me.broker_id
          THEN CASE WHEN fp.captor_broker_2_id IS NOT NULL THEN 'Captador · Fifty' ELSE 'Captador' END
      END,
      CASE
        WHEN fp.captor_broker_2_id = me.broker_id THEN 'Captador · Fifty'
      END,
      CASE
        WHEN fp.manager_broker_id = me.broker_id THEN 'Gerente'
      END
    ], NULL)::text[] AS roles,
    (
      CASE WHEN fp.seller_broker_id = me.broker_id THEN fp.seller_amount ELSE 0 END
      + CASE WHEN fp.seller_broker_2_id = me.broker_id THEN fp.seller_amount_2 ELSE 0 END
      + CASE WHEN fp.captor_broker_id = me.broker_id THEN fp.captor_amount ELSE 0 END
      + CASE WHEN fp.captor_broker_2_id = me.broker_id THEN fp.captor_amount_2 ELSE 0 END
      + CASE WHEN fp.manager_broker_id = me.broker_id THEN fp.manager_amount ELSE 0 END
    )::numeric AS own_amount
  FROM public.financial_payments fp
  JOIN public.sales s ON s.id = fp.sale_id
  CROSS JOIN me
  WHERE me.broker_id IS NOT NULL
    AND (
      fp.seller_broker_id = me.broker_id
      OR fp.seller_broker_2_id = me.broker_id
      OR fp.captor_broker_id = me.broker_id
      OR fp.captor_broker_2_id = me.broker_id
      OR fp.manager_broker_id = me.broker_id
    )
    AND extract(year FROM s.sale_date)::integer = _year
    AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
  ORDER BY s.sale_date DESC, fp.created_at DESC;
$$;

DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.my_financial_results(integer, integer)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 10. RANKING SEGURO COM CRÉDITOS DE 0,5
-- =========================================================

DROP FUNCTION IF EXISTS public.ranking_summary(integer, integer);

CREATE FUNCTION public.ranking_summary(
  _year integer,
  _month integer DEFAULT NULL
)
RETURNS TABLE(
  broker_id uuid,
  signed_count numeric,
  signed_vgv numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH relevant_sales AS (
    SELECT s.*
    FROM public.sales s
    WHERE s.status::text = 'signed'
      AND extract(year FROM s.sale_date)::integer = _year
      AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
  ),
  credits AS (
    SELECT
      s.broker_id,
      CASE WHEN s.is_fifty = true AND s.fifty_broker_id IS NOT NULL THEN 0.5::numeric ELSE 1::numeric END AS sale_credit,
      s.sale_value * CASE WHEN s.is_fifty = true AND s.fifty_broker_id IS NOT NULL THEN 0.5::numeric ELSE 1::numeric END AS vgv_credit
    FROM relevant_sales s

    UNION ALL

    SELECT
      s.fifty_broker_id AS broker_id,
      0.5::numeric AS sale_credit,
      s.sale_value * 0.5::numeric AS vgv_credit
    FROM relevant_sales s
    WHERE s.is_fifty = true
      AND s.fifty_broker_id IS NOT NULL
      AND s.fifty_broker_id <> s.broker_id
  )
  SELECT
    b.id AS broker_id,
    coalesce(sum(c.sale_credit), 0)::numeric AS signed_count,
    coalesce(sum(c.vgv_credit), 0)::numeric AS signed_vgv
  FROM public.brokers b
  LEFT JOIN credits c ON c.broker_id = b.id
  WHERE b.active = true
    AND (public.is_admin() OR b.id = public.current_broker_id())
  GROUP BY b.id;
$$;

DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE
ON FUNCTION public.ranking_summary(integer, integer)
TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 11. FINAL
-- =========================================================

SELECT 'FIFTY DE VENDAS, CAPTACOES E FINANCEIRO INSTALADO COM SUCESSO' AS resultado;
