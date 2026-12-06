-- A base de cálculo deste rateio é exclusivamente a comissão imobiliária da
-- venda (financial_payments.brokerage_commission_amount). Nunca é o valor do
-- imóvel. Sem coordenação elegível, a alíquota histórica de captação (10%) é
-- preservada. Com coordenação elegível, cada participação recebe 5% da mesma
-- comissão, com arredondamento decimal no banco.

ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS coordinator_broker_id uuid REFERENCES public.brokers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS coordinator_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coordinator_amount numeric(14,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_payments'::regclass
      AND conname = 'financial_payments_coordinator_snapshot_check'
  ) THEN
    ALTER TABLE public.financial_payments
      ADD CONSTRAINT financial_payments_coordinator_snapshot_check CHECK (
        (coordinator_broker_id IS NULL AND coordinator_share_pct = 0 AND coordinator_amount = 0)
        OR
        (coordinator_broker_id IS NOT NULL AND coordinator_share_pct = 5.00 AND coordinator_amount >= 0)
      );
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS financial_payments_coordinator_idx
  ON public.financial_payments(coordinator_broker_id)
  WHERE coordinator_broker_id IS NOT NULL;

ALTER TABLE public.financial_payment_resets
  ADD COLUMN IF NOT EXISTS coordinator_broker_id uuid,
  ADD COLUMN IF NOT EXISTS coordinator_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coordinator_amount numeric(14,2) NOT NULL DEFAULT 0;

-- A chave composta já impede duplicar a mesma participação. Amplia-se somente
-- o domínio de papéis para representar a coordenação como participação própria.
DO $$
DECLARE
  role_check_name text;
BEGIN
  SELECT c.conname INTO role_check_name
  FROM pg_constraint c
  WHERE c.conrelid = 'public.financial_participant_allocations'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%role%'
  LIMIT 1;

  IF role_check_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.financial_participant_allocations DROP CONSTRAINT %I', role_check_name);
  END IF;

  ALTER TABLE public.financial_participant_allocations
    ADD CONSTRAINT financial_participant_allocations_role_check
    CHECK (role IN ('venda', 'captacao', 'coordenacao', 'gerencia'));
END;
$$;

CREATE OR REPLACE FUNCTION public.rebuild_financial_participant_allocations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  people uuid[];
  role_name text;
  pool numeric(14,2);
  recipient_count integer;
  recipient_index integer;
  recipient uuid;
  cumulative numeric(14,2);
  allocation numeric(14,2);
BEGIN
  SELECT * INTO sale_row FROM public.sales WHERE id = NEW.sale_id;

  -- Idempotência: qualquer reprocessamento reconstrói o retrato inteiro do
  -- pagamento em vez de acrescentar uma segunda participação.
  DELETE FROM public.financial_participant_allocations WHERE payment_id = NEW.id;

  FOR role_name IN SELECT unnest(ARRAY['venda', 'captacao', 'coordenacao', 'gerencia']) LOOP
    IF role_name = 'venda' THEN
      people := ARRAY[sale_row.broker_id]
        || coalesce(sale_row.seller_partner_ids, '{}'::uuid[])
        || CASE WHEN sale_row.fifty_broker_id IS NOT NULL THEN ARRAY[sale_row.fifty_broker_id] ELSE '{}'::uuid[] END;
      pool := coalesce(NEW.seller_amount, 0) + coalesce(NEW.seller_amount_2, 0);
    ELSIF role_name = 'captacao' THEN
      people := CASE WHEN cardinality(sale_row.captor_broker_ids) > 0 THEN sale_row.captor_broker_ids
        ELSE array_remove(ARRAY[NEW.captor_broker_id, NEW.captor_broker_2_id], NULL) END;
      pool := coalesce(NEW.captor_amount, 0) + coalesce(NEW.captor_amount_2, 0);
    ELSIF role_name = 'coordenacao' THEN
      people := array_remove(ARRAY[NEW.coordinator_broker_id], NULL);
      pool := coalesce(NEW.coordinator_amount, 0);
    ELSE
      people := CASE WHEN cardinality(sale_row.manager_broker_ids) > 0 THEN sale_row.manager_broker_ids
        ELSE array_remove(ARRAY[NEW.manager_broker_id], NULL) END;
      pool := coalesce(NEW.manager_amount, 0);
    END IF;

    SELECT coalesce(array_agg(x ORDER BY x), '{}'::uuid[]) INTO people
    FROM (SELECT DISTINCT unnest(people) x) distinct_people
    WHERE x IS NOT NULL;

    recipient_count := cardinality(people);
    IF recipient_count = 0 THEN
      CONTINUE;
    END IF;

    cumulative := 0;
    FOR recipient_index IN 1..recipient_count LOOP
      recipient := people[recipient_index];
      allocation := CASE
        WHEN recipient_index = recipient_count THEN round(pool - cumulative, 2)
        ELSE round(pool / recipient_count, 2)
      END;
      cumulative := cumulative + allocation;
      INSERT INTO public.financial_participant_allocations (payment_id, sale_id, broker_id, role, amount)
      VALUES (NEW.id, NEW.sale_id, recipient, role_name, greatest(allocation, 0));
    END LOOP;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.rebuild_financial_participant_allocations() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rebuild_financial_participants ON public.financial_payments;
CREATE TRIGGER trg_rebuild_financial_participants
AFTER INSERT OR UPDATE OF seller_amount, seller_amount_2, captor_amount, captor_amount_2,
  coordinator_amount, manager_amount, seller_broker_id, seller_broker_2_id,
  captor_broker_id, captor_broker_2_id, coordinator_broker_id, manager_broker_id
ON public.financial_payments
FOR EACH ROW EXECUTE FUNCTION public.rebuild_financial_participant_allocations();

CREATE OR REPLACE FUNCTION public.generate_financial_authorization(
  _sale_id uuid,
  _commission_pct numeric,
  _captor_broker_id uuid,
  _manager_broker_id uuid,
  _captor_broker_2_id uuid DEFAULT NULL::uuid,
  _seller_prize_amount numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_id uuid;
  seller_2_id uuid;
  coordinator_broker uuid;
  commission_amount numeric(14,2);
  seller_pool numeric(14,2);
  captor_pool numeric(14,2);
  coordinator_value numeric(14,2) := 0;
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
  IF public.eleve_role() <> 'administrativo' OR NOT public.eleve_staff_can('financial', true) THEN
    RAISE EXCEPTION 'Somente a Secretária pode gerar autorizações de pagamento.';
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

  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  IF sale_row.status::text <> 'signed' THEN
    RAISE EXCEPTION 'Somente vendas assinadas podem gerar autorização de pagamento.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_payments WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Esta venda já possui uma autorização financeira registrada.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = sale_row.broker_id) THEN
    RAISE EXCEPTION 'Corretor vendedor não encontrado.';
  END IF;
  seller_2_id := CASE WHEN sale_row.is_fifty = true AND sale_row.fifty_broker_id IS NOT NULL THEN sale_row.fifty_broker_id ELSE NULL END;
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

  -- A conta precisa continuar ativa/elegível no momento da geração. O ID do
  -- broker é resolvido somente aqui e fica congelado no lançamento financeiro.
  IF sale_row.coordinator_user_id IS NOT NULL
     AND public.is_eligible_capture_coordinator(sale_row.coordinator_user_id) THEN
    SELECT p.broker_id INTO coordinator_broker
    FROM public.profiles p
    JOIN public.brokers b ON b.id = p.broker_id
    WHERE p.id = sale_row.coordinator_user_id;
  END IF;

  commission_amount := round(sale_row.sale_value * (_commission_pct / 100), 2);
  seller_pool := round(commission_amount * 0.35, 2);
  manager_value := round(commission_amount * 0.05, 2);
  prize_total := round(_seller_prize_amount, 2);

  IF coordinator_broker IS NULL THEN
    -- Sem coordenador válido mantém exatamente a regra existente de 10%.
    captor_pool := round(commission_amount * 0.10, 2);
  ELSE
    -- Com coordenador válido, cada papel recebe 5% da mesma comissão-base.
    captor_pool := round(commission_amount * 0.05, 2);
    coordinator_value := round(commission_amount * 0.05, 2);
  END IF;

  IF seller_2_id IS NOT NULL THEN
    seller_value := round(seller_pool / 2, 2);
    seller_value_2 := seller_pool - seller_value;
    prize_value := round(prize_total / 2, 2);
    prize_value_2 := prize_total - prize_value;
  ELSE
    seller_value := seller_pool;
    prize_value := prize_total;
  END IF;
  seller_value := seller_value + prize_value;
  seller_value_2 := seller_value_2 + prize_value_2;

  IF _captor_broker_2_id IS NOT NULL THEN
    captor_value := round(captor_pool / 2, 2);
    captor_value_2 := captor_pool - captor_value;
  ELSE
    captor_value := captor_pool;
  END IF;

  company_value := commission_amount - seller_value - seller_value_2 - captor_value - captor_value_2
    - coordinator_value - manager_value;

  PERFORM set_config('eleve.payment_rpc', 'on', true);
  INSERT INTO public.financial_payments (
    sale_id, brokerage_commission_pct, brokerage_commission_amount, seller_broker_id, seller_broker_2_id,
    captor_broker_id, captor_broker_2_id, coordinator_broker_id, manager_broker_id,
    seller_share_pct, captor_share_pct, coordinator_share_pct, manager_share_pct,
    seller_prize_amount, seller_amount, seller_amount_2, captor_amount, captor_amount_2,
    coordinator_amount, manager_amount, company_net_amount, payment_status,
    authorization_generated_at, authorization_generated_by, paid_at, paid_by, signed_at, signed_by
  ) VALUES (
    _sale_id, _commission_pct, commission_amount, sale_row.broker_id, seller_2_id,
    _captor_broker_id, _captor_broker_2_id, coordinator_broker, _manager_broker_id,
    35.00, CASE WHEN coordinator_broker IS NULL THEN 10.00 ELSE 5.00 END,
    CASE WHEN coordinator_broker IS NULL THEN 0.00 ELSE 5.00 END, 5.00,
    prize_total, seller_value, seller_value_2, captor_value, captor_value_2,
    coordinator_value, manager_value, company_value, 'authorization_generated',
    now(), auth.uid(), NULL, NULL, NULL, NULL
  ) RETURNING id INTO payment_id;

  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role)
  VALUES (payment_id, _sale_id, 'generated', auth.uid(), public.eleve_role());
  RETURN payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_financial_authorization(uuid, numeric, uuid, uuid, uuid, numeric) TO authenticated;

-- Uma alteração de coordenação depois de uma autorização exige estorno auditado;
-- assim a alíquota/beneficiário do documento já emitido não muda silenciosamente.
CREATE OR REPLACE FUNCTION public.protect_sale_participants_after_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (
    OLD.broker_id IS DISTINCT FROM NEW.broker_id
    OR OLD.fifty_broker_id IS DISTINCT FROM NEW.fifty_broker_id
    OR OLD.is_fifty IS DISTINCT FROM NEW.is_fifty
    OR OLD.seller_partner_ids IS DISTINCT FROM NEW.seller_partner_ids
    OR OLD.captor_broker_ids IS DISTINCT FROM NEW.captor_broker_ids
    OR OLD.manager_broker_ids IS DISTINCT FROM NEW.manager_broker_ids
    OR OLD.capture_id IS DISTINCT FROM NEW.capture_id
    OR OLD.coordinator_user_id IS DISTINCT FROM NEW.coordinator_user_id
    OR OLD.coordinator_overridden IS DISTINCT FROM NEW.coordinator_overridden
    OR OLD.coordinator_override_reason IS DISTINCT FROM NEW.coordinator_override_reason
  ) AND EXISTS (SELECT 1 FROM public.financial_payments WHERE sale_id = OLD.id) THEN
    RAISE EXCEPTION 'Esta venda já possui autorização financeira. Desfaça a autorização pelo fluxo auditado antes de alterar participantes ou coordenação.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_sale_participants_after_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_protect_sale_participants_after_payment ON public.sales;
CREATE TRIGGER trg_protect_sale_participants_after_payment
BEFORE UPDATE OF broker_id, fifty_broker_id, is_fifty, seller_partner_ids, captor_broker_ids,
  manager_broker_ids, capture_id, coordinator_user_id, coordinator_overridden, coordinator_override_reason
ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.protect_sale_participants_after_payment();

-- A sincronização da captação não altera uma venda já autorizada. O reset abaixo
-- preserva o snapshot, remove as alocações por cascade e só então re-herda a fonte.
CREATE OR REPLACE FUNCTION public.sync_sales_from_capture_coordinator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id
     AND NEW.coordinator_name_snapshot IS NOT DISTINCT FROM OLD.coordinator_name_snapshot THEN
    RETURN NEW;
  END IF;

  UPDATE public.sales s
  SET coordinator_user_id = NEW.coordinator_user_id,
      coordinator_name_snapshot = NEW.coordinator_name_snapshot,
      coordinator_overridden = false,
      coordinator_override_reason = NULL
  WHERE s.capture_id = NEW.id
    AND s.coordinator_overridden IS FALSE
    AND NOT EXISTS (SELECT 1 FROM public.financial_payments fp WHERE fp.sale_id = s.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_sales_from_capture_coordinator() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reset_financial_payment(_sale_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  payment_row public.financial_payments%ROWTYPE;
  reset_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas Administrador pode desfazer um pagamento.';
  END IF;
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  SELECT * INTO payment_row FROM public.financial_payments WHERE sale_id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta venda já está pendente e não possui pagamento ou autorização para desfazer.';
  END IF;

  INSERT INTO public.financial_payment_resets (
    original_payment_id, sale_id, property_code, sale_date, sale_value, previous_payment_status,
    brokerage_commission_pct, brokerage_commission_amount, seller_broker_id, seller_broker_2_id,
    captor_broker_id, captor_broker_2_id, coordinator_broker_id, manager_broker_id,
    seller_share_pct, captor_share_pct, coordinator_share_pct, manager_share_pct,
    seller_prize_amount, seller_amount, seller_amount_2, captor_amount, captor_amount_2,
    coordinator_amount, manager_amount, company_net_amount,
    previous_authorization_generated_at, previous_paid_at, reset_at, reset_by
  ) VALUES (
    payment_row.id, sale_row.id, sale_row.property_code, sale_row.sale_date, sale_row.sale_value, payment_row.payment_status,
    payment_row.brokerage_commission_pct, payment_row.brokerage_commission_amount, payment_row.seller_broker_id, payment_row.seller_broker_2_id,
    payment_row.captor_broker_id, payment_row.captor_broker_2_id, payment_row.coordinator_broker_id, payment_row.manager_broker_id,
    payment_row.seller_share_pct, payment_row.captor_share_pct, payment_row.coordinator_share_pct, payment_row.manager_share_pct,
    payment_row.seller_prize_amount, payment_row.seller_amount, payment_row.seller_amount_2, payment_row.captor_amount,
    payment_row.captor_amount_2, payment_row.coordinator_amount, payment_row.manager_amount, payment_row.company_net_amount,
    payment_row.authorization_generated_at, payment_row.paid_at, now(), auth.uid()
  ) RETURNING id INTO reset_id;

  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role)
  VALUES (payment_row.id, _sale_id, 'reset', auth.uid(), 'gestor');

  DELETE FROM public.financial_payments WHERE id = payment_row.id;

  -- Depois do estorno, a venda que herda da captação volta à fonte de verdade.
  -- A proteção acima não dispara porque o pagamento já não existe.
  IF sale_row.capture_id IS NOT NULL AND sale_row.coordinator_overridden IS FALSE THEN
    UPDATE public.sales s
    SET coordinator_user_id = c.coordinator_user_id,
        coordinator_name_snapshot = c.coordinator_name_snapshot,
        coordinator_overridden = false,
        coordinator_override_reason = NULL
    FROM public.property_captures c
    WHERE s.id = sale_row.id
      AND c.id = sale_row.capture_id;
  END IF;

  RETURN reset_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.reset_financial_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_financial_payment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_financial_results(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(payment_id uuid, sale_id uuid, property_code text, sale_date date, payment_status text, paid_at timestamptz, roles text[], own_amount numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT fp.id, s.id, s.property_code, s.sale_date, fp.payment_status, fp.paid_at,
    array_agg(CASE a.role
      WHEN 'venda' THEN 'Corretor vendedor'
      WHEN 'captacao' THEN 'Captador'
      WHEN 'coordenacao' THEN 'Coordenação'
      ELSE 'Gerência'
    END ORDER BY a.role),
    sum(a.amount)::numeric
  FROM public.financial_participant_allocations a
  JOIN public.financial_payments fp ON fp.id = a.payment_id
  JOIN public.sales s ON s.id = a.sale_id
  WHERE a.broker_id = public.current_broker_id()
    AND extract(year FROM s.sale_date)::integer = _year
    AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
  GROUP BY fp.id, s.id, s.property_code, s.sale_date, fp.payment_status, fp.paid_at
  ORDER BY s.sale_date DESC;
$$;

REVOKE ALL ON FUNCTION public.my_financial_results(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_financial_results(integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
