-- Só a conta autenticada precisa chamar (as políticas RLS); o anônimo não.
DO $g$ BEGIN IF to_regprocedure('public.developer_account_off(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.developer_account_off(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.developer_account_off(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.developer_account_off(uuid) TO authenticated'; END IF; END $g$;
