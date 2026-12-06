-- Corretor edita as próprias vendas (proprietário, comprador, endereço, observações, contrato) e registra distrato.
--  * Vendas aguardando assinatura: o corretor também ajusta código, valor, data e comissão.
--  * Vendas assinadas: só os dados descritivos; valor, código, data e comissão continuam do Gestor (têm efeito no financeiro e no ranking).
--  * Distrato: a venda vira "caída" (cancelled) com motivo e data; se já existe autorização de pagamento, só o Gestor desfaz.
-- Tudo passa por funções que conferem de quem é a venda; o corretor não ganha escrita direta além da que já tinha. Idempotente.

ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS distrato_date date;

CREATE OR REPLACE FUNCTION public.update_my_sale_details(_sale_id uuid, _patch jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  mine uuid := public.current_broker_id();
  admin boolean := public.is_admin();
  key text;
  descriptive text[] := ARRAY['seller_name', 'buyer_name', 'property_address', 'notes', 'contract_path', 'contract_name'];
  pending_only text[] := ARRAY['property_code', 'sale_value', 'sale_date', 'commission_amount', 'commission_pct', 'commission_due_date'];
BEGIN
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  IF NOT admin AND (mine IS NULL OR mine NOT IN (sale_row.broker_id, coalesce(sale_row.fifty_broker_id, sale_row.broker_id))) THEN
    RAISE EXCEPTION 'Você só edita as vendas em que é o corretor vendedor.';
  END IF;
  IF jsonb_typeof(_patch) <> 'object' THEN RAISE EXCEPTION 'Dados inválidos.'; END IF;
  IF NOT admin AND sale_row.status::text = 'cancelled' THEN RAISE EXCEPTION 'Esta venda está caída (distrato). Peça ao gestor para reativá-la.'; END IF;
  FOR key IN SELECT jsonb_object_keys(_patch) LOOP
    IF NOT (key = ANY (descriptive) OR key = ANY (pending_only)) THEN RAISE EXCEPTION 'O campo % não pode ser alterado por aqui.', key; END IF;
    IF NOT admin AND key = ANY (pending_only) AND sale_row.status::text <> 'pending_signature' THEN
      RAISE EXCEPTION 'Depois da assinatura, valor, código, data e comissão só o gestor altera (isso afeta o financeiro e o ranking).';
    END IF;
  END LOOP;
  IF _patch ? 'sale_value' AND (coalesce((_patch->>'sale_value')::numeric, 0) <= 0) THEN RAISE EXCEPTION 'Informe um valor de venda válido.'; END IF;
  IF _patch ? 'property_code' AND coalesce(btrim(_patch->>'property_code'), '') = '' THEN RAISE EXCEPTION 'Informe o código do imóvel.'; END IF;
  UPDATE public.sales SET
    seller_name = CASE WHEN _patch ? 'seller_name' THEN nullif(left(btrim(_patch->>'seller_name'), 200), '') ELSE seller_name END,
    buyer_name = CASE WHEN _patch ? 'buyer_name' THEN nullif(left(btrim(_patch->>'buyer_name'), 200), '') ELSE buyer_name END,
    property_address = CASE WHEN _patch ? 'property_address' THEN nullif(left(btrim(_patch->>'property_address'), 300), '') ELSE property_address END,
    notes = CASE WHEN _patch ? 'notes' THEN nullif(left(btrim(_patch->>'notes'), 2000), '') ELSE notes END,
    contract_path = CASE WHEN _patch ? 'contract_path' THEN nullif(_patch->>'contract_path', '') ELSE contract_path END,
    contract_name = CASE WHEN _patch ? 'contract_name' THEN nullif(left(_patch->>'contract_name', 200), '') ELSE contract_name END,
    property_code = CASE WHEN _patch ? 'property_code' THEN left(btrim(_patch->>'property_code'), 80) ELSE property_code END,
    sale_value = CASE WHEN _patch ? 'sale_value' THEN (_patch->>'sale_value')::numeric ELSE sale_value END,
    sale_date = CASE WHEN _patch ? 'sale_date' THEN (_patch->>'sale_date')::date ELSE sale_date END,
    commission_amount = CASE WHEN _patch ? 'commission_amount' THEN nullif(_patch->>'commission_amount', '')::numeric ELSE commission_amount END,
    commission_pct = CASE WHEN _patch ? 'commission_pct' THEN nullif(_patch->>'commission_pct', '')::numeric ELSE commission_pct END,
    commission_due_date = CASE WHEN _patch ? 'commission_due_date' THEN nullif(_patch->>'commission_due_date', '')::date ELSE commission_due_date END,
    updated_at = now()
  WHERE id = _sale_id;
  RETURN _sale_id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.update_my_sale_details(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_my_sale_details(uuid, jsonb) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_my_sale_details(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_my_sale_details(uuid, jsonb) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.register_sale_distrato(_sale_id uuid, _reason text, _date date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
  mine uuid := public.current_broker_id();
  admin boolean := public.is_admin();
BEGIN
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
  IF NOT admin AND (mine IS NULL OR mine NOT IN (sale_row.broker_id, coalesce(sale_row.fifty_broker_id, sale_row.broker_id))) THEN
    RAISE EXCEPTION 'Você só registra distrato nas vendas em que é o corretor vendedor.';
  END IF;
  IF sale_row.status::text = 'cancelled' THEN RAISE EXCEPTION 'Esta venda já está registrada como caída.'; END IF;
  IF coalesce(char_length(btrim(_reason)), 0) < 5 THEN RAISE EXCEPTION 'Explique o motivo do distrato (pelo menos 5 caracteres).'; END IF;
  IF NOT admin AND EXISTS (SELECT 1 FROM public.financial_payments WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Esta venda já tem autorização de pagamento. Avise o gestor para tratar o distrato no Financeiro.';
  END IF;
  UPDATE public.sales SET
    status = 'cancelled', cancel_reason = left(btrim(_reason), 500), cancelled_at = now(), cancelled_by = (SELECT auth.uid()),
    distrato_date = coalesce(_date, (now() AT TIME ZONE 'America/Sao_Paulo')::date), updated_at = now()
  WHERE id = _sale_id;
  RETURN _sale_id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.register_sale_distrato(uuid, text, date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.register_sale_distrato(uuid, text, date) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.register_sale_distrato(uuid, text, date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.register_sale_distrato(uuid, text, date) TO authenticated'; END IF; END $g$;

-- Reativar (o gestor muda o status de volta): limpa o registro do distrato para não ficar motivo velho numa venda ativa.
CREATE OR REPLACE FUNCTION public.sales_clear_distrato() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status::text = 'cancelled' AND NEW.status::text <> 'cancelled' THEN
    NEW.cancel_reason := NULL; NEW.cancelled_at := NULL; NEW.cancelled_by := NULL; NEW.distrato_date := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sales_clear_distrato ON public.sales;
CREATE TRIGGER sales_clear_distrato BEFORE UPDATE OF status ON public.sales FOR EACH ROW EXECUTE FUNCTION public.sales_clear_distrato();

NOTIFY pgrst, 'reload schema';
