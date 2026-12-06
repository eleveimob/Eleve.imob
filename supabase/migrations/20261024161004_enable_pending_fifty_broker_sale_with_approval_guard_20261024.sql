DROP POLICY IF EXISTS eleve_broker_sales_insert ON public.sales;
CREATE POLICY eleve_broker_sales_insert ON public.sales FOR INSERT TO authenticated
WITH CHECK (
 public.has_page_access('sales',true)
 AND broker_id=public.current_broker_id()
 AND status::text='pending_signature'
);
DROP POLICY IF EXISTS eleve_broker_sales_update ON public.sales;
CREATE POLICY eleve_broker_sales_update ON public.sales FOR UPDATE TO authenticated
USING (
 public.has_page_access('sales',true) AND broker_id=public.current_broker_id()
 AND status::text='pending_signature'
)
WITH CHECK (
 public.has_page_access('sales',true) AND broker_id=public.current_broker_id()
 AND status::text='pending_signature'
);
-- Corretor só pode fazer sua venda ficar pendente. Gestor aprova e prepara a comissão.
