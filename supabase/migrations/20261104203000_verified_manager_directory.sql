-- Diretório de gerentes e gestores (nomes e IDs apenas), para o campo "Gerentes responsáveis" de propostas e vendas.
-- Aditivo e idempotente. Não expõe telefone, e-mail nem dados bancários (mesmo critério de verified_broker_directory).
CREATE OR REPLACE FUNCTION public.verified_manager_directory()
RETURNS TABLE(id uuid, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
  ) THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
  RETURN QUERY
    SELECT DISTINCT b.id, b.name FROM public.brokers b
    JOIN public.profiles p ON p.broker_id = b.id
    WHERE b.active = true AND p.approved IS TRUE AND p.access_status = 'approved' AND p.assigned_role IN ('gerente', 'gestor')
    ORDER BY b.name;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.verified_manager_directory()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.verified_manager_directory() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.verified_manager_directory()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.verified_manager_directory() TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
