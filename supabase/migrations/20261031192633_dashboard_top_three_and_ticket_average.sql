-- Correspondente à migration já aplicada no Supabase, versão 20261031192633.
-- Retornos restritos: não expõe vendas ou valores financeiros individuais.
CREATE OR REPLACE FUNCTION public.dashboard_company_ticket_average(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _average numeric;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Período inválido';
  END IF;
  SELECT round(avg(s.sale_value)::numeric, 2)
    INTO _average FROM public.sales s
    WHERE s.status::text = 'signed'
      AND extract(year FROM s.sale_date)::integer = _year
      AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month);
  RETURN _average;
END;
$function$
;
DO $g$ BEGIN IF to_regprocedure('public.dashboard_company_ticket_average(integer,integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.dashboard_company_ticket_average(integer,integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.dashboard_company_ticket_average(integer,integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.dashboard_company_ticket_average(integer,integer) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.dashboard_top_three_sales(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(broker_id uuid, broker_name text, ranking_position bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Período inválido';
  END IF;
  RETURN QUERY
  WITH credits AS (
    SELECT
      b.id,
      b.name,
      coalesce(sum(c.share), 0)::numeric AS sales_count,
      coalesce(sum(c.share * c.sale_value), 0)::numeric AS vgv_for_order
    FROM public.brokers b
    LEFT JOIN LATERAL (
      SELECT s.sale_value,
        CASE
          WHEN s.broker_id = b.id THEN CASE WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id IS NOT NULL THEN 0.5::numeric ELSE 1::numeric END
          WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id = b.id THEN 0.5::numeric
          ELSE 0::numeric
        END AS share
      FROM public.sales s
      WHERE s.status::text = 'signed'
        AND extract(year FROM s.sale_date)::integer = _year
        AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
        AND (s.broker_id = b.id OR (coalesce(s.is_fifty, false) AND s.fifty_broker_id = b.id))
    ) c ON TRUE
    WHERE b.active IS TRUE AND b.archived_at IS NULL
    GROUP BY b.id, b.name
  ),
  ranked AS (
    SELECT credits.id, credits.name, credits.sales_count, credits.vgv_for_order,
      rank() OVER (ORDER BY credits.sales_count DESC, credits.vgv_for_order DESC) AS place
    FROM credits
  )
  SELECT r.id, r.name::text, r.place
  FROM ranked r
  WHERE r.sales_count > 0
  ORDER BY r.sales_count DESC, r.vgv_for_order DESC, r.name, r.id
  LIMIT 3;
END;
$function$
;
DO $g$ BEGIN IF to_regprocedure('public.dashboard_top_three_sales(integer,integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.dashboard_top_three_sales(integer,integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.dashboard_top_three_sales(integer,integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.dashboard_top_three_sales(integer,integer) TO authenticated'; END IF; END $g$;
