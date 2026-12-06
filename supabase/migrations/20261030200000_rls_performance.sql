-- Desempenho do banco (avisos do Supabase Advisor):
--  1) Políticas de segurança que chamavam auth.uid() linha a linha passam a calcular o usuário uma vez por consulta
--     ((SELECT auth.uid())). Mesma regra de acesso, listas grandes bem mais rápidas.
--  2) Toda chave estrangeira sem índice ganha um índice (exclusões e junções deixam de varrer a tabela inteira).
-- Idempotente.

DO $$
DECLARE
  p record;
  new_qual text;
  new_check text;
  sql text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND ((qual ~ 'auth\.uid\(\)' AND qual !~* 'select auth\.uid\(\)') OR (with_check ~ 'auth\.uid\(\)' AND with_check !~* 'select auth\.uid\(\)'))
  LOOP
    new_qual := CASE WHEN p.qual IS NULL THEN NULL ELSE replace(p.qual, 'auth.uid()', '(SELECT auth.uid())') END;
    new_check := CASE WHEN p.with_check IS NULL THEN NULL ELSE replace(p.with_check, 'auth.uid()', '(SELECT auth.uid())') END;
    sql := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
    IF new_qual IS NOT NULL THEN sql := sql || format(' USING (%s)', new_qual); END IF;
    IF new_check IS NOT NULL THEN sql := sql || format(' WITH CHECK (%s)', new_check); END IF;
    EXECUTE sql;
  END LOOP;
END $$;

DO $$
DECLARE
  fk record;
  index_name text;
BEGIN
  FOR fk IN
    SELECT c.conrelid::regclass AS tbl, c.conname, cl.relname, array_agg(a.attname ORDER BY k.ord) AS cols
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace AND n.nspname = 'public'
    CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
    WHERE c.contype = 'f'
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indrelid = c.conrelid AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey
      )
    GROUP BY c.conrelid, c.conname, cl.relname
  LOOP
    index_name := left(fk.relname || '_' || array_to_string(fk.cols, '_') || '_fk_idx', 63);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %s (%s)', index_name, fk.tbl, (SELECT string_agg(quote_ident(col), ', ') FROM unnest(fk.cols) AS col));
  END LOOP;
END $$;
