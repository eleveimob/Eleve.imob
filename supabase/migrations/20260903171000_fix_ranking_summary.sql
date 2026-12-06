-- Keep the public ranking aggregate available even when detailed sales are RLS-restricted.
CREATE OR REPLACE FUNCTION public.ranking_summary(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, signed_count bigint, signed_vgv numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.broker_id,
    count(*)::bigint AS signed_count,
    coalesce(sum(s.sale_value), 0)::numeric AS signed_vgv
  FROM public.sales s
  JOIN public.brokers b ON b.id = s.broker_id
  WHERE b.active
    AND s.status = 'signed'
    AND s.sale_date >= CASE
      WHEN _month IS NULL THEN make_date(_year, 1, 1)
      ELSE make_date(_year, _month, 1)
    END
    AND s.sale_date < CASE
      WHEN _month IS NULL THEN make_date(_year + 1, 1, 1)
      ELSE (make_date(_year, _month, 1) + interval '1 month')::date
    END
  GROUP BY s.broker_id;
$$;

DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.ranking_summary(integer, integer) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ranking_summary(integer, integer) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ranking_summary(integer, integer) TO service_role'; END IF; END $g$;
