-- Ranking de locações do mês comercial (dia 6 a dia 5): só locações assinadas; o corretor e os "outros corretores" dividem a locação em partes iguais.
-- Qualquer conta aprovada vê o ranking (só nome, foto e totais), igual ao ranking de vendas; a tabela de locações continua restrita por RLS.
CREATE OR REPLACE FUNCTION public.rental_ranking(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, rentals_count numeric, rent_total numeric, ranking_position bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved')
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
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
  )
  SELECT b.id, b.name, b.photo_url, round(t.n, 2), round(t.v, 2), rank() OVER (ORDER BY t.n DESC, t.v DESC)
    FROM totals t JOIN public.brokers b ON b.id = t.pid
   ORDER BY t.n DESC, t.v DESC, b.name;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.rental_ranking(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.rental_ranking(integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.rental_ranking(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.rental_ranking(integer, integer) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
