CREATE OR REPLACE FUNCTION public.generate_financial_authorization(_sale_id uuid, _commission_pct numeric, _captor_broker_id uuid, _manager_broker_id uuid, _captor_broker_2_id uuid DEFAULT NULL::uuid, _seller_prize_amount numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  coordinator_id uuid;
  coordinator_value numeric(14,2) := 0;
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
  coordinator_id := sale_row.coordinator_broker_id;
  IF coordinator_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.brokers b JOIN public.profiles p ON p.broker_id=b.id
    WHERE b.id=coordinator_id AND b.active IS TRUE AND b.archived_at IS NULL
      AND p.approved IS TRUE AND p.access_status='approved'
  ) THEN RAISE EXCEPTION 'O coordenador precisa manter cadastro ativo e aprovado para receber esta autorização.'; END IF;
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

  commission_amount := round(sale_row.sale_value * (_commission_pct / 100), 2);
  seller_pool := round(commission_amount * 0.35, 2);
  captor_pool := round(commission_amount * CASE WHEN coordinator_id IS NULL THEN 0.10 ELSE 0.05 END, 2);
  coordinator_value := CASE WHEN coordinator_id IS NULL THEN 0 ELSE round(commission_amount * 0.05, 2) END;
  manager_value := round(commission_amount * 0.05, 2);
  prize_total := round(_seller_prize_amount, 2);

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

  company_value := commission_amount - seller_value - seller_value_2 - captor_value - captor_value_2 - manager_value - coordinator_value;

  PERFORM set_config('eleve.payment_rpc', 'on', true);
  INSERT INTO public.financial_payments (
    sale_id, brokerage_commission_pct, brokerage_commission_amount, seller_broker_id, seller_broker_2_id,
    captor_broker_id, captor_broker_2_id, manager_broker_id, seller_share_pct, captor_share_pct, manager_share_pct,
    seller_prize_amount, seller_amount, seller_amount_2, captor_amount, captor_amount_2, manager_amount,
    coordinator_broker_id, coordination_share_pct, coordination_amount, company_net_amount,
    payment_status, authorization_generated_at, authorization_generated_by, paid_at, paid_by, signed_at, signed_by
  ) VALUES (
    _sale_id, _commission_pct, commission_amount, sale_row.broker_id, seller_2_id,
    _captor_broker_id, _captor_broker_2_id, _manager_broker_id, 35.00, CASE WHEN coordinator_id IS NULL THEN 10.00 ELSE 5.00 END, 5.00,
    prize_total, seller_value, seller_value_2, captor_value, captor_value_2, manager_value,
    coordinator_id, CASE WHEN coordinator_id IS NULL THEN 0 ELSE 5.00 END, coordinator_value, company_value,
    'authorization_generated', now(), auth.uid(), NULL, NULL, NULL, NULL
  ) RETURNING id INTO payment_id;
  INSERT INTO public.financial_payment_events (payment_id, sale_id, action, actor, actor_role) VALUES (payment_id, _sale_id, 'generated', auth.uid(), public.eleve_role());
  RETURN payment_id;
END;
$function$
;
DROP TRIGGER IF EXISTS guard_coordinator_payment_until_allocation_supported ON public.financial_payments;
DO $g$ BEGIN IF to_regprocedure('public.generate_financial_authorization(uuid,numeric,uuid,uuid,uuid,numeric)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.generate_financial_authorization(uuid,numeric,uuid,uuid,uuid,numeric) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.generate_financial_authorization(uuid,numeric,uuid,uuid,uuid,numeric)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.generate_financial_authorization(uuid,numeric,uuid,uuid,uuid,numeric) TO authenticated'; END IF; END $g$;
NOTIFY pgrst,'reload schema';