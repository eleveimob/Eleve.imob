-- Roleta ELEVE: fluxo manual e automático usam a mesma rotina
-- de sorteio auditável, com data civil da região de São Paulo.
CREATE OR REPLACE FUNCTION public.generate_attendance_order(_broker_ids uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT public.is_admin() THEN
   RAISE EXCEPTION 'Somente gestor autenticado e aprovado pode gerar a roleta.';
 END IF;
 RETURN public._generate_attendance_order_core(_broker_ids, (SELECT auth.uid()));
END $$;
DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.generate_attendance_order(uuid[]) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.generate_attendance_order(uuid[])') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.generate_attendance_order(uuid[]) TO authenticated'; END IF; END $g$;
