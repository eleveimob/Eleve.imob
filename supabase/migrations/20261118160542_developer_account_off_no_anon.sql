-- Só a conta autenticada precisa chamar (as políticas RLS); o anônimo não.
REVOKE ALL ON FUNCTION public.developer_account_off(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.developer_account_off(uuid) TO authenticated;
