-- Fechar acesso anônimo no esquema corporativo, mesmo se uma RLS mudar no futuro.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM anon;

-- Consultas de papel devem observar a identidade real do solicitante.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
 SELECT coalesce(
   (_user_id = (select auth.uid()) OR public.is_admin())
   AND EXISTS(
     SELECT 1 FROM public.user_roles r
     WHERE r.user_id = _user_id AND r.role = _role
   ), false
 )
$$;
DO $g$ BEGIN IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated,service_role'; END IF; END $g$;
