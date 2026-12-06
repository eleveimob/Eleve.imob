-- Alinha o repositório ao banco real: a última migração que redefinia public.is_admin (20260906150000) a reduzia a um e-mail fixo e ignorava user_roles.
-- Num banco recriado só pelas migrações, os gestores por cargo perderiam o admin. Esta é a definição que está em produção (idêntica: aplicar de novo não muda nada).
-- Lembrete: o cliente service_role das Edge Functions NÃO passa por aqui (auth.uid() é vazio); lá use supabase/functions/_shared/adminCheck.ts.
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(
    _user_id = (SELECT auth.uid()) AND EXISTS (
      SELECT 1 FROM public.user_roles r
      JOIN public.profiles p ON p.id = r.user_id
      WHERE r.user_id = _user_id
        AND r.role = 'admin'::public.app_role
        AND p.approved IS TRUE AND p.access_status = 'approved'
    ), FALSE
  );
$function$;
