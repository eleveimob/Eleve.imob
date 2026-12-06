-- Lista as tabelas do sistema (somente o servidor executa).
CREATE OR REPLACE FUNCTION public.backup_list_tables()
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.relname::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND coalesce(current_setting('request.jwt.claim.role',true),'') = 'service_role'  -- trava extra: só a chave de serviço
  ORDER BY c.relname;
$$;

-- Devolve uma página de uma tabela como JSON (somente o servidor executa).
CREATE OR REPLACE FUNCTION public.backup_table_page(_table text, _offset integer, _limit integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = _table
  ) THEN
    RAISE EXCEPTION 'Tabela inválida.';
  END IF;

  EXECUTE format(
    'SELECT coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) FROM (SELECT * FROM public.%I ORDER BY 1 LIMIT %s OFFSET %s) t',
    _table, greatest(1, least(coalesce(_limit, 1000), 5000)), greatest(0, coalesce(_offset, 0))
  ) INTO result;
  RETURN result;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.backup_list_tables()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_list_tables() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_page(text, integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_table_page(text, integer, integer) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_list_tables()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_list_tables() TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_page(text, integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_table_page(text, integer, integer) TO service_role'; END IF; END $g$;
