-- Gerentes veem o ranking apenas da própria equipe (pedido do gestor em 02/12/2026; substitui o de 30/11).
-- Vale para vendas, locações e para "Sua posição no ranking". Gestor e corretor não mudam.

-- NULL = sem recorte. Para o gerente: ele, os corretores da equipe, o gerente e o subgerente.
CREATE OR REPLACE FUNCTION public.eleve_ranking_scope()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT CASE WHEN public.eleve_role() = 'gerente' THEN public.eleve_team_broker_ids() END
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_ranking_scope()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_ranking_scope() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.sales_ranking_board(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, sales_count numeric, sales_vgv numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE scope uuid[];
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid())) OR coalesce(public.eleve_role(), '') IN ('gestor', 'gerente')
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year IS NULL OR _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
  scope := public.eleve_ranking_scope();
  RETURN QUERY SELECT c.broker_id, c.broker_name, c.photo_url, c.signed_count, c.signed_vgv
    FROM public.sales_ranking_credits(_year, _month) c
   WHERE scope IS NULL OR c.broker_id = ANY (scope)
   ORDER BY c.signed_count DESC, c.signed_vgv DESC, c.broker_name;
END $$;

CREATE OR REPLACE FUNCTION public.my_ranking_position(_year integer, _month integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH credits AS (
    SELECT c.* FROM public.sales_ranking_credits(_year, _month) c
     WHERE public.eleve_ranking_scope() IS NULL OR c.broker_id = ANY (public.eleve_ranking_scope())
  ), ranked AS (
    SELECT c.broker_id, c.signed_count, c.signed_vgv,
           rank() OVER (ORDER BY c.signed_count DESC, c.signed_vgv DESC) AS sales_position,
           rank() OVER (ORDER BY c.signed_vgv DESC, c.signed_count DESC) AS vgv_position
      FROM credits c
  )
  SELECT jsonb_build_object(
    'sales_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.sales_position END,
    'vgv_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.vgv_position END,
    'ranked_brokers', (SELECT count(*) FROM credits WHERE signed_count > 0 OR signed_vgv > 0),
    'total_brokers', (SELECT count(*) FROM credits),
    'signed_count', r.signed_count,
    'signed_vgv', r.signed_vgv
  )
    FROM ranked r
   WHERE r.broker_id = public.current_broker_id();
$$;

CREATE OR REPLACE FUNCTION public.rental_ranking(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, rentals_count numeric, rent_total numeric, ranking_position bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE full_view boolean; scope uuid[];
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved')
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
  full_view := public.is_admin((SELECT auth.uid())) OR public.eleve_role() IN ('gestor', 'gerente');
  scope := public.eleve_ranking_scope();
  RETURN QUERY
  WITH r AS (
    SELECT x.rent_value, x.broker_id AS main_id, coalesce(x.partner_broker_ids, ARRAY[]::uuid[]) AS partners
      FROM public.rentals x
     WHERE x.status = 'signed'
       AND extract(year FROM x.contract_date)::int = _year
       AND (_month IS NULL OR extract(month FROM x.contract_date)::int = _month)
  ), credits AS (
    SELECT p.pid, 1.0 / (1 + cardinality(array_remove(r.partners, r.main_id))) AS share, r.rent_value
      FROM r CROSS JOIN LATERAL unnest(ARRAY[r.main_id] || array_remove(r.partners, r.main_id)) AS p(pid)
  ), totals AS (
    SELECT c.pid, sum(c.share) AS n, sum(c.share * c.rent_value) AS v FROM credits c GROUP BY c.pid
  ), ranked AS (
    SELECT b.id, b.name, b.photo_url AS photo, t.n, t.v, rank() OVER (ORDER BY t.n DESC, t.v DESC) AS pos
      FROM totals t JOIN public.brokers b ON b.id = t.pid
     WHERE scope IS NULL OR t.pid = ANY (scope)
  )
  SELECT k.id, k.name::text, k.photo::text, CASE WHEN full_view THEN round(k.n, 2) END, CASE WHEN full_view THEN round(k.v, 2) END, k.pos
    FROM ranked k
   WHERE full_view OR k.pos <= 3
   ORDER BY k.pos, k.name;
END $$;
