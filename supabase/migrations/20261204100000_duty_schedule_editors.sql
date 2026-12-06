-- Pedido do gestor: liberar a uma conta específica a montagem das escalas de plantão (além do gestor).
-- Quem está liberado fica em duty_schedule_editors; só o gestor altera a lista. A liberação só vale enquanto a conta
-- estiver aprovada e com perfil que consulta escalas (corretor nunca entra).
CREATE TABLE IF NOT EXISTS public.duty_schedule_editors (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.duty_schedule_editors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.duty_schedule_editors FROM anon;
GRANT SELECT, INSERT, DELETE ON public.duty_schedule_editors TO authenticated;
DROP POLICY IF EXISTS "duty editors admin" ON public.duty_schedule_editors;
CREATE POLICY "duty editors admin" ON public.duty_schedule_editors FOR ALL TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.can_edit_duty_schedules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.is_admin((SELECT auth.uid())) OR (
    coalesce(public.eleve_role_can('schedules'), false)
    AND EXISTS (SELECT 1 FROM public.duty_schedule_editors e WHERE e.user_id = (SELECT auth.uid()))
  )
$$;
DO $g$ BEGIN IF to_regprocedure('public.can_edit_duty_schedules()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_edit_duty_schedules() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_edit_duty_schedules()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_edit_duty_schedules() TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "duty schedules editor write" ON public.duty_schedules;
CREATE POLICY "duty schedules editor write" ON public.duty_schedules FOR ALL TO authenticated
  USING (public.can_edit_duty_schedules()) WITH CHECK (public.can_edit_duty_schedules());
DROP POLICY IF EXISTS "duty prefs editor write" ON public.broker_duty_prefs;
CREATE POLICY "duty prefs editor write" ON public.broker_duty_prefs FOR ALL TO authenticated
  USING (public.can_edit_duty_schedules()) WITH CHECK (public.can_edit_duty_schedules());
DROP POLICY IF EXISTS "unavailability editor write" ON public.broker_unavailability;
CREATE POLICY "unavailability editor write" ON public.broker_unavailability FOR ALL TO authenticated
  USING (public.can_edit_duty_schedules()) WITH CHECK (public.can_edit_duty_schedules());
DROP POLICY IF EXISTS "duty locations editor write" ON public.duty_locations;
CREATE POLICY "duty locations editor write" ON public.duty_locations FOR ALL TO authenticated
  USING (public.can_edit_duty_schedules()) WITH CHECK (public.can_edit_duty_schedules());
