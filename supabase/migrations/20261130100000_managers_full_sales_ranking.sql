-- Gerentes passam a ver no dashboard o ranking de vendas com todos os corretores (pedido do gestor em 30/11/2026).
-- Só saem nome, foto, quantidade e VGV creditados: nenhuma venda, cliente, imóvel ou comissão. O corretor comum segue no Top 3.
-- A mesma contagem passa a valer para "Sua posição no ranking" (antes ignorava vendedores parceiros além do Fifty).

-- Uso interno (sem acesso pela API): crédito de cada corretor, igual a buildRanking em src/lib/ranking.ts.
CREATE OR REPLACE FUNCTION public.sales_ranking_credits(_year integer, _month integer)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, signed_count numeric, signed_vgv numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH shares AS (
    SELECT u.pid, 1::numeric / cardinality(p.ids) AS share, s.sale_value
      FROM public.sales s
     CROSS JOIN LATERAL (
       SELECT array_agg(DISTINCT x) AS ids
         FROM unnest(ARRAY[s.broker_id]
                     || CASE WHEN s.is_fifty AND s.fifty_broker_id IS NOT NULL THEN ARRAY[s.fifty_broker_id] ELSE '{}'::uuid[] END
                     || coalesce(s.seller_partner_ids, '{}'::uuid[])) AS x
        WHERE x IS NOT NULL
     ) p
     CROSS JOIN LATERAL unnest(p.ids) AS u(pid)
     WHERE s.status::text = 'signed'
       AND extract(year FROM public.commercial_competence(coalesce(s.proposal_date, s.sale_date)))::int = _year
       AND (_month IS NULL OR extract(month FROM public.commercial_competence(coalesce(s.proposal_date, s.sale_date)))::int = _month)
  )
  SELECT b.id, b.name::text, b.photo_url::text,
         round(coalesce(sum(sh.share), 0), 6), round(coalesce(sum(sh.share * sh.sale_value), 0)::numeric, 6)
    FROM public.brokers b
    LEFT JOIN shares sh ON sh.pid = b.id
   WHERE b.archived_at IS NULL
   GROUP BY b.id, b.name, b.photo_url
$$;
DO $g$ BEGIN IF to_regprocedure('public.sales_ranking_credits(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sales_ranking_credits(integer, integer) FROM PUBLIC, anon, authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.sales_ranking_board(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, photo_url text, sales_count numeric, sales_vgv numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid())) OR coalesce(public.eleve_role(), '') IN ('gestor', 'gerente')
  ) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
  IF _year IS NULL OR _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido'; END IF;
  RETURN QUERY SELECT c.broker_id, c.broker_name, c.photo_url, c.signed_count, c.signed_vgv
    FROM public.sales_ranking_credits(_year, _month) c
   ORDER BY c.signed_count DESC, c.signed_vgv DESC, c.broker_name;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.sales_ranking_board(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sales_ranking_board(integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sales_ranking_board(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.sales_ranking_board(integer, integer) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.my_ranking_position(_year integer, _month integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH credits AS (
    SELECT * FROM public.sales_ranking_credits(_year, _month)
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
DO $g$ BEGIN IF to_regprocedure('public.my_ranking_position(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_ranking_position(integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_ranking_position(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_ranking_position(integer, integer) TO authenticated, service_role'; END IF; END $g$;
