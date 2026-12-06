-- ELEVE - DESFAZ o INSTALL_SECURITY_HARDENING.sql (permissões de funções e buckets)
-- Execute TODO este script no SQL Editor do Lovable Cloud.
-- Não apaga nem altera nenhum dado: só devolve as permissões ao padrão do Supabase.
-- Idempotente: seguro para executar novamente.

-- 1) Funções: volta ao padrão (executáveis por PUBLIC, anon, authenticated e service_role).
--    As regras de segurança das funções continuam dentro delas (auth.uid(), is_admin, RLS).
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC, anon, authenticated, service_role;

-- As funções do backup nunca podem ficar abertas a usuários comuns.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'backup\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

-- 2) Padrões para objetos futuros voltam ao normal.
DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Sem permissão para alterar privilégios padrão; ignorado.';
END $$;

-- 3) Garante que o usuário logado enxerga as tabelas que o app lê.
--    (a RLS continua decidindo QUAIS linhas cada pessoa vê)
GRANT SELECT ON public.brokers TO authenticated, service_role;

-- Resultado: confira o total de corretores visíveis ao sistema.
SELECT count(*) AS corretores_no_banco FROM public.brokers;
