-- Privacidade do ranking de locações (igual ao de vendas): gestor, gerente e administradores veem quantidade e valor de todos;
-- o corretor vê só nome e posição dos três primeiros (quantidade e valor vêm vazios).
CREATE OR REPLACE FUNCTION public.rental_ranking(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, rentals_count numeric, rent_total numeric, ranking_position bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE full_view boolean;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved')
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
  full_view := public.is_admin((SELECT auth.uid())) OR public.eleve_role() IN ('gestor', 'gerente');
  RETURN QUERY
  WITH r AS (
    SELECT x.rent_value, x.broker_id AS main_id, coalesce(x.partner_broker_ids, ARRAY[]::uuid[]) AS partners
      FROM public.rentals x
     WHERE x.status = 'signed'
       AND extract(year FROM public.commercial_competence(x.contract_date))::int = _year
       AND (_month IS NULL OR extract(month FROM public.commercial_competence(x.contract_date))::int = _month)
  ), credits AS (
    SELECT p.pid, 1.0 / (1 + cardinality(array_remove(r.partners, r.main_id))) AS share, r.rent_value
      FROM r CROSS JOIN LATERAL unnest(ARRAY[r.main_id] || array_remove(r.partners, r.main_id)) AS p(pid)
  ), totals AS (
    SELECT c.pid, sum(c.share) AS n, sum(c.share * c.rent_value) AS v FROM credits c GROUP BY c.pid
  ), ranked AS (
    SELECT b.id, b.name, b.photo_url AS photo, t.n, t.v, rank() OVER (ORDER BY t.n DESC, t.v DESC) AS pos
      FROM totals t JOIN public.brokers b ON b.id = t.pid
  )
  SELECT k.id, k.name, k.photo, CASE WHEN full_view THEN round(k.n, 2) END, CASE WHEN full_view THEN round(k.v, 2) END, k.pos
    FROM ranked k
   WHERE full_view OR k.pos <= 3
   ORDER BY k.pos, k.name;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.rental_ranking(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.rental_ranking(integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.rental_ranking(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.rental_ranking(integer, integer) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
