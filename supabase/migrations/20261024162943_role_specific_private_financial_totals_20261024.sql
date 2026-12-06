-- Consolidação financeira por FUNÇÃO do próprio usuário:
-- evita que quem é vendedor e captador na mesma venda conte o repasse total duas vezes.
CREATE OR REPLACE FUNCTION public.my_financial_role_totals(_year integer,_month integer DEFAULT NULL)
RETURNS TABLE(role text, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT a.role, sum(a.amount)::numeric
  FROM public.financial_participant_allocations a
  JOIN public.sales s ON s.id = a.sale_id
  WHERE a.broker_id = public.current_broker_id()
    AND extract(year FROM s.sale_date)::integer = _year
    AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
  GROUP BY a.role
  ORDER BY a.role
$$;
DO $g$ BEGIN IF to_regprocedure('public.my_financial_role_totals(integer,integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_financial_role_totals(integer,integer) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_financial_role_totals(integer,integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_financial_role_totals(integer,integer) TO authenticated'; END IF; END $g$;
