-- Bloqueio preventivo: não gerar autorização incorreta enquanto o rateio de coordenação
-- não estiver validado no motor financeiro. Vendas sem coordenação continuam intactas.
CREATE OR REPLACE FUNCTION public.guard_coordinator_payment_until_allocation_supported()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.sales s WHERE s.id=NEW.sale_id AND s.coordinator_broker_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Autorização com coordenação aguarda ativação do rateio validado de 5%% + 5%%. Nenhum pagamento foi lançado.';
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_coordinator_payment_until_allocation_supported ON public.financial_payments;
CREATE TRIGGER guard_coordinator_payment_until_allocation_supported BEFORE INSERT ON public.financial_payments
FOR EACH ROW EXECUTE FUNCTION public.guard_coordinator_payment_until_allocation_supported();
DO $g$ BEGIN IF to_regprocedure('public.guard_coordinator_payment_until_allocation_supported()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.guard_coordinator_payment_until_allocation_supported() FROM PUBLIC, anon, authenticated'; END IF; END $g$;