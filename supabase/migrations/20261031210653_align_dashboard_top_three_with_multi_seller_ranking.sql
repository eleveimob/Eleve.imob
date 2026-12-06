CREATE OR REPLACE FUNCTION public.dashboard_top_three_sales(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, broker_name text, ranking_position bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.approved IS TRUE AND p.access_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200
     OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Período inválido';
  END IF;

  -- Mesmos participantes de saleBrokerIds (src/lib/ranking.ts): corretor
  -- principal, Fifty ativo e todos os seller_partner_ids, sem duplicações.
  RETURN QUERY
  WITH shares AS (
    SELECT u.broker_id,
      1::numeric / cardinality(participants.ids) AS share,
      s.sale_value
    FROM public.sales s
    CROSS JOIN LATERAL (
      SELECT array_agg(DISTINCT id) AS ids
      FROM unnest(
        array[s.broker_id]
        || CASE WHEN s.is_fifty AND s.fifty_broker_id IS NOT NULL
                THEN array[s.fifty_broker_id] ELSE '{}'::uuid[] END
        || coalesce(s.seller_partner_ids,'{}'::uuid[])
      ) AS id
      WHERE id IS NOT NULL
    ) participants
    CROSS JOIN LATERAL unnest(participants.ids) u(broker_id)
    WHERE s.status::text = 'signed'
      AND extract(year FROM s.sale_date)::integer = _year
      AND (_month IS NULL OR extract(month FROM s.sale_date)::integer = _month)
  ),
  credits AS (
    SELECT b.id, b.name::text AS name,
      coalesce(sum(sh.share),0)::numeric AS count,
      coalesce(sum(sh.share * sh.sale_value),0)::numeric AS vgv
    FROM public.brokers b
    LEFT JOIN shares sh ON sh.broker_id = b.id
    WHERE b.active IS TRUE AND b.archived_at IS NULL
    GROUP BY b.id,b.name
  ),
  ranked AS (
    SELECT c.id,c.name,c.count,c.vgv,
      rank() OVER (ORDER BY c.count DESC,c.vgv DESC) AS place
    FROM credits c
  )
  SELECT r.id,r.name,r.place
  FROM ranked r WHERE r.count>0
  ORDER BY r.count DESC,r.vgv DESC,r.name,r.id
  LIMIT 3;
END
$$;