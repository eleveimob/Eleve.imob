-- Ticket médio da imobiliária (derivado do VGV e do número de vendas da empresa) é só do gestor; corretor e gerente veem apenas os próprios resultados.
CREATE OR REPLACE FUNCTION public.dashboard_company_ticket_average(_year integer, _month integer DEFAULT NULL::integer)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE _average numeric;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.is_admin((SELECT auth.uid())) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
  SELECT round(avg(s.sale_value)::numeric, 2) INTO _average FROM public.sales s
   WHERE s.status::text = 'signed' AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
     AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month);
  RETURN _average;
END;
$function$;
