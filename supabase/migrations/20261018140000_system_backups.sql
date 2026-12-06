-- BACKUP DIÁRIO DO SISTEMA
-- Registro dos backups, área privada de arquivos e funções de leitura usadas só pelo servidor.

CREATE TABLE IF NOT EXISTS public.system_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  kind text NOT NULL DEFAULT 'automatic' CHECK (kind IN ('automatic', 'manual')),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'incomplete', 'error')),
  folder text,
  parts jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ "path": "...", "label": "...", "size": 123 }]
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text
);

CREATE INDEX IF NOT EXISTS system_backups_created_idx ON public.system_backups (created_at DESC);

ALTER TABLE public.system_backups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.system_backups FROM PUBLIC, anon;
GRANT SELECT ON public.system_backups TO authenticated;
GRANT ALL ON public.system_backups TO service_role;

DROP POLICY IF EXISTS "system backups manager read" ON public.system_backups;
CREATE POLICY "system backups manager read" ON public.system_backups
FOR SELECT TO authenticated
USING (public.is_admin());

-- Área privada dos arquivos de backup (partes de até ~50 MB).
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('system-backups', 'system-backups', false, 157286400)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "system backups files manager read" ON storage.objects;
CREATE POLICY "system backups files manager read" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'system-backups' AND public.is_admin());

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
    AND coalesce(auth.role(), '') = 'service_role'  -- trava extra: só a chave de serviço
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
  IF coalesce(auth.role(), '') <> 'service_role' THEN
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
