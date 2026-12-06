CREATE OR REPLACE FUNCTION public.my_financial_results(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(payment_id uuid, sale_id uuid, property_code text, sale_date date, payment_status text, paid_at timestamp with time zone, roles text[], own_amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at,
  array_agg(CASE a.role WHEN 'venda' THEN 'Corretor vendedor'
     WHEN 'captacao' THEN 'Captador' WHEN 'coordenacao' THEN 'Coordenação' ELSE 'Gerência' END ORDER BY a.role),
  sum(a.amount)::numeric
 FROM public.financial_participant_allocations a
 JOIN public.financial_payments fp ON fp.id=a.payment_id
 JOIN public.sales s ON s.id=a.sale_id
 WHERE a.broker_id=public.current_broker_id() AND
   extract(year FROM s.sale_date)::integer=_year AND
   (_month IS NULL OR extract(month FROM s.sale_date)::integer=_month)
 GROUP BY fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at
 ORDER BY s.sale_date DESC;
$function$
; 
alter table public.financial_payments drop constraint if exists financial_payments_full_commission_reconcile;
alter table public.financial_payments add constraint financial_payments_full_commission_reconcile check (
 abs(coalesce(seller_amount,0)+coalesce(seller_amount_2,0)+coalesce(captor_amount,0)+coalesce(captor_amount_2,0)+coalesce(manager_amount,0)+coalesce(coordination_amount,0)+coalesce(company_net_amount,0)-brokerage_commission_amount) <= 0.01
);
DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer,integer)') IS NOT NULL THEN EXECUTE 'revoke all on function public.my_financial_results(integer,integer) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer,integer)') IS NOT NULL THEN EXECUTE 'grant execute on function public.my_financial_results(integer,integer) to authenticated'; END IF; END $g$;