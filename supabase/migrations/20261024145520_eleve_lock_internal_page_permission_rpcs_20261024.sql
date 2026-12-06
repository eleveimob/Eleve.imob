-- Supabase ELEVE: reduzir superfície de RPC privilegiadas no acesso público.
-- As funções de assinatura/autorização por código continuam acessíveis conforme fluxo público existente.
REVOKE ALL ON FUNCTION public.my_page_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_page_permissions() TO authenticated;
REVOKE ALL ON FUNCTION public.replace_user_page_permissions(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_user_page_permissions(uuid,jsonb) TO authenticated;
