-- Supabase ELEVE: reduzir superfície de RPC privilegiadas no acesso público.
-- As funções de assinatura/autorização por código continuam acessíveis conforme fluxo público existente.
DO $g$ BEGIN IF to_regprocedure('public.my_page_permissions()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_page_permissions() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_page_permissions()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_page_permissions() TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.replace_user_page_permissions(uuid,jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.replace_user_page_permissions(uuid,jsonb) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.replace_user_page_permissions(uuid,jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.replace_user_page_permissions(uuid,jsonb) TO authenticated'; END IF; END $g$;
