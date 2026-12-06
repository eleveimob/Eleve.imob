-- ELEVE - AUDITORIA DE SEGURANÇA (SOMENTE LEITURA)
-- Execute no SQL Editor. Não altera nada. Rode antes e depois do INSTALL_SECURITY_HARDENING.sql.
-- Cada bloco devolve uma tabela; o ideal é cada um vir como indicado nos comentários.

-- 1) Tabelas do schema public SEM RLS  (ideal: nenhuma linha)
SELECT c.relname AS tabela_sem_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
ORDER BY 1;

-- 2) Funções que o visitante anônimo (sem login) consegue executar
--    (ideal: somente as 7 funções públicas do sistema)
SELECT p.proname AS funcao, pg_get_function_identity_arguments(p.oid) AS argumentos
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY 1;

-- 3) Tabelas/views em que o anônimo tem algum privilégio
--    (ideal: attendance_live_snapshot, attendance_checkin_snapshot e brokers)
SELECT c.relname AS tabela,
       string_agg(DISTINCT g.privilege_type, ', ' ORDER BY g.privilege_type) AS privilegios
FROM information_schema.role_table_grants g
JOIN pg_class c ON c.relname = g.table_name
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = g.table_schema
WHERE g.table_schema = 'public' AND g.grantee = 'anon'
GROUP BY c.relname
ORDER BY 1;

-- 4) Buckets de arquivos PÚBLICOS  (ideal: nenhum dos 3 buckets do sistema aparecer)
SELECT id AS bucket, public AS publico, file_size_limit
FROM storage.buckets
WHERE public IS TRUE
ORDER BY 1;

-- 5) Quem tem papel de administrador (confira se são só as pessoas certas)
SELECT ur.user_id, p.email, ur.role
FROM public.user_roles ur
LEFT JOIN public.profiles p ON p.id = ur.user_id
WHERE ur.role::text = 'admin'
ORDER BY 2;

-- 6) Contas ainda NÃO aprovadas (revise e remova as que você não reconhece)
SELECT id, email, full_name, created_at
FROM public.profiles
WHERE approved IS NOT TRUE
ORDER BY created_at DESC;
