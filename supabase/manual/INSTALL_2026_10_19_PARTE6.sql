-- =====================================================================
-- ELEVE · SQL parte 6 — posição do corretor no ranking (pode rodar mais de uma vez)
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Posição do corretor logado no ranking (vendas e VGV) do mês ou do ano, sem expor os outros corretores.
-- Mesmas regras do ranking do gestor: só vendas assinadas; Fifty conta 0,5 venda e 50% do VGV para cada um;
-- empates dividem a posição; sem vendas no período = posição 0.
CREATE OR REPLACE FUNCTION public.my_ranking_position(_year integer, _month integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH credits AS (
    SELECT
      b.id AS broker_id,
      coalesce(sum(c.share) FILTER (WHERE c.status = 'signed'), 0) AS signed_count,
      coalesce(sum(c.share * c.sale_value) FILTER (WHERE c.status = 'signed'), 0) AS signed_vgv
    FROM public.brokers b
    LEFT JOIN LATERAL (
      SELECT
        s.status::text AS status,
        s.sale_value,
        CASE
          WHEN s.broker_id = b.id THEN CASE WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id IS NOT NULL THEN 0.5 ELSE 1 END
          WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id = b.id THEN 0.5
          ELSE 0
        END AS share
      FROM public.sales s
      WHERE (s.broker_id = b.id OR s.fifty_broker_id = b.id)
        AND extract(year FROM s.sale_date) = _year
        AND (_month IS NULL OR extract(month FROM s.sale_date) = _month)
    ) c ON true
    GROUP BY b.id
  ),
  ranked AS (
    SELECT
      broker_id,
      signed_count,
      signed_vgv,
      rank() OVER (ORDER BY signed_count DESC, signed_vgv DESC) AS sales_position,
      rank() OVER (ORDER BY signed_vgv DESC, signed_count DESC) AS vgv_position
    FROM credits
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

REVOKE ALL ON FUNCTION public.my_ranking_position(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_ranking_position(integer, integer) TO authenticated, service_role;
