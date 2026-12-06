-- Backup completo do gestor: paginação estável, contagem exata por tabela e catálogo (migrações, agendamentos, buckets e políticas).
-- Todas as funções só respondem à chave de serviço (a Edge Function daily-backup valida antes que quem pediu é Gestor).

-- A paginação antiga usava ORDER BY 1, que não é estável quando a primeira coluna repete valores: linhas podiam sair duplicadas ou faltar.
-- Agora ordena pela chave primária (ou por ctid quando a tabela não tem chave) e continua limitada às tabelas de public.
CREATE OR REPLACE FUNCTION public.backup_table_page(_table text, _offset integer, _limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
  order_by text;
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

  SELECT string_agg(format('%I', a.attname), ', ' ORDER BY k.ord) INTO order_by
  FROM pg_index i
  CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
  JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
  WHERE i.indrelid = format('public.%I', _table)::regclass AND i.indisprimary;

  EXECUTE format(
    'SELECT coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) FROM (SELECT * FROM public.%I ORDER BY %s LIMIT %s OFFSET %s) t',
    _table, coalesce(order_by, 'ctid'), greatest(1, least(coalesce(_limit, 1000), 5000)), greatest(0, coalesce(_offset, 0))
  ) INTO result;
  RETURN result;
END;
$function$;

-- Contagem exata de linhas de todas as tabelas de public (base do manifesto e do verificador).
CREATE OR REPLACE FUNCTION public.backup_table_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb := '{}'::jsonb;
  t record;
  n bigint;
BEGIN
  IF coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;
  FOR t IN
    SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', t.name) INTO n;
    result := result || jsonb_build_object(t.name, n);
  END LOOP;
  RETURN result;
END;
$function$;

-- Estrutura que o ZIP precisa para uma restauração completa além dos dados: migrações aplicadas, agendamentos, buckets e políticas.
-- Nunca inclui segredos (o Vault não é lido).
CREATE OR REPLACE FUNCTION public.backup_extra_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;
  RETURN jsonb_build_object(
    'migracoes', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.version) FROM (SELECT version, name FROM supabase_migrations.schema_migrations) m), '[]'::jsonb),
    'agendamentos', coalesce((SELECT jsonb_agg(to_jsonb(j) ORDER BY j.jobid) FROM (SELECT jobid, jobname, schedule, active, command FROM cron.job) j), '[]'::jsonb),
    'buckets', coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM (SELECT id, name, public, file_size_limit, allowed_mime_types FROM storage.buckets) b), '[]'::jsonb),
    'politicas', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.schemaname, p.tablename, p.policyname) FROM (SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname IN ('public', 'storage')) p), '[]'::jsonb)
  );
END;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.backup_table_page(text, integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_table_page(text, integer, integer) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_counts()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_table_counts() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_extra_catalog()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.backup_extra_catalog() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_page(text, integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_table_page(text, integer, integer) TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_table_counts()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_table_counts() TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.backup_extra_catalog()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.backup_extra_catalog() TO service_role'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
