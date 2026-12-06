-- ELEVE - DIAGNÓSTICO: "os corretores sumiram" (SOMENTE LEITURA)
-- Execute TODO este script no SQL Editor do Lovable Cloud. Não altera nada.
-- Devolve uma única tabela (item / valor). Me envie o resultado inteiro.

SELECT 1 AS ordem, 'corretores_cadastrados_total' AS item, count(*)::text AS valor FROM public.brokers
UNION ALL SELECT 2, 'corretores_ativos', count(*)::text FROM public.brokers WHERE active
UNION ALL SELECT 3, 'rls_ligado_em_brokers', relrowsecurity::text FROM pg_class WHERE oid = 'public.brokers'::regclass
UNION ALL SELECT 4, 'policies_em_brokers', count(*)::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'brokers'
UNION ALL SELECT 5, 'authenticated_pode_ler_brokers', has_table_privilege('authenticated', 'public.brokers', 'SELECT')::text
UNION ALL SELECT 6, 'funcao ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') authenticated_executa',
       has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname IN ('is_admin', 'current_broker_id', 'has_role')
UNION ALL SELECT 7, 'policy_brokers: ' || policyname || ' [' || cmd || ']', coalesce(qual, '-')
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'brokers'
UNION ALL SELECT 8, 'papel: ' || coalesce(p.email, ur.user_id::text), ur.role::text
  FROM public.user_roles ur LEFT JOIN public.profiles p ON p.id = ur.user_id
UNION ALL SELECT 9, 'conta_nao_aprovada: ' || coalesce(email, id::text), coalesce(access_status, '-')
  FROM public.profiles WHERE approved IS NOT TRUE
ORDER BY 1, 2;
