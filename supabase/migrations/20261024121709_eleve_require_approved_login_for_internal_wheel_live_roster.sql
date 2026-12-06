-- O painel/roleta/tablet passou a exigir login e perfil aprovado.
-- Remover a exposição direta de nomes e fotos de corretores a visitantes anônimos.
REVOKE SELECT ON public.attendance_live_snapshot FROM anon;
REVOKE SELECT ON public.attendance_checkin_snapshot FROM anon;
DROP POLICY IF EXISTS eleve_tablet_today_read ON public.attendance_live_snapshot;
DROP POLICY IF EXISTS eleve_tablet_active_roster_read ON public.attendance_checkin_snapshot;
CREATE POLICY eleve_roleta_approved_staff_today ON public.attendance_live_snapshot
FOR SELECT TO authenticated
USING(
 attendance_date = ((now() AT TIME ZONE 'America/Sao_Paulo')::date)
 AND EXISTS(SELECT 1 FROM public.profiles p
   WHERE p.id=(SELECT auth.uid()) AND p.approved AND p.access_status='approved')
);
CREATE POLICY eleve_tablet_approved_roster ON public.attendance_checkin_snapshot
FOR SELECT TO authenticated
USING(active IS TRUE AND EXISTS(SELECT 1 FROM public.profiles p
 WHERE p.id=(SELECT auth.uid()) AND p.approved AND p.access_status='approved'));
