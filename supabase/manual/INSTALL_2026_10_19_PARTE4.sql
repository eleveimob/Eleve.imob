-- =====================================================================
-- ELEVE · SQL parte 4 — previsão de recebimentos (pode rodar mais de uma vez)
--  Data de recebimento da comissão na venda + função da previsão dos corretores.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Data prevista para a imobiliária receber a comissão (lida do contrato pelo smart scan)
-- e a função que alimenta a "Previsão de recebimentos" do corretor.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS commission_due_date date;
CREATE INDEX IF NOT EXISTS sales_commission_due_idx ON public.sales (commission_due_date) WHERE commission_due_date IS NOT NULL;

-- Vendas em que o corretor logado recebe (vendedor, Fifty ou captador do imóvel), com vencimento
-- da comissão de 60 dias atrás até 60 dias à frente. Só os campos necessários para a previsão.
CREATE OR REPLACE FUNCTION public.my_receivables_forecast()
RETURNS TABLE (
  id uuid,
  broker_id uuid,
  fifty_broker_id uuid,
  property_code text,
  sale_value numeric,
  status text,
  commission_amount numeric,
  commission_pct numeric,
  commission_due_date date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.broker_id, s.fifty_broker_id, s.property_code, s.sale_value, s.status::text,
         s.commission_amount, s.commission_pct, s.commission_due_date
  FROM public.sales s
  WHERE public.current_broker_id() IS NOT NULL
    AND s.commission_due_date IS NOT NULL
    AND s.commission_due_date BETWEEN ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 60) AND ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 60)
    AND s.status::text <> 'cancelled'
    AND (
      s.broker_id = public.current_broker_id()
      OR s.fifty_broker_id = public.current_broker_id()
      OR EXISTS (
        SELECT 1 FROM public.property_captures c
        WHERE lower(trim(c.property_code)) = lower(trim(s.property_code))
          AND (c.broker_id = public.current_broker_id() OR c.fifty_broker_id = public.current_broker_id())
      )
    );
$$;

REVOKE ALL ON FUNCTION public.my_receivables_forecast() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_receivables_forecast() TO authenticated, service_role;
