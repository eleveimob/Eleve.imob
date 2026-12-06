-- Backup diário em erro desde a segunda quinzena de novembro: "assisted_property_search_results: canceling statement due to statement
-- timeout". A paginação por OFFSET lia dezenas de milhares de linhas para descartar antes de devolver a página (9,6 s com OFFSET 100.000,
-- acima do limite de 8 s). Esta função continua a partir da última chave lida, com custo igual em qualquer página.
-- Devolve NULL para tabelas sem chave primária de uma coluna só (o backup usa então a paginação antiga).
CREATE OR REPLACE FUNCTION public.backup_table_page_after(_table text, _after text, _limit integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE
  key_name text;
  key_type text;
  result jsonb;
BEGIN
  IF coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = _table
  ) THEN
    RAISE EXCEPTION 'Tabela inválida.';
  END IF;

  SELECT a.attname, format_type(a.atttypid, a.atttypmod) INTO key_name, key_type
    FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
   WHERE i.indrelid = format('public.%I', _table)::regclass AND i.indisprimary AND i.indnkeyatts = 1;
  IF key_name IS NULL THEN RETURN NULL; END IF;

  EXECUTE format(
    'SELECT jsonb_build_object(''rows'', coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.%1$I), ''[]''::jsonb), ''last'', (array_agg(t.%1$I ORDER BY t.%1$I DESC))[1]::text) '
    'FROM (SELECT * FROM public.%2$I %3$s ORDER BY %1$I LIMIT %4$s) t',
    key_name, _table,
    CASE WHEN _after IS NULL THEN '' ELSE format('WHERE %I > $1::%s', key_name, key_type) END,
    greatest(1, least(coalesce(_limit, 1000), 5000))
  ) INTO result USING _after;
  RETURN result;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_page_after(text, text, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_table_page_after(text, text, integer) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_page_after(text, text, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_table_page_after(text, text, integer) TO service_role'; END IF; END $g$;
