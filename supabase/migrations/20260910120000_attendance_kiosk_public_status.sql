-- ELEVE: Roleta Live Tablet - permite que qualquer corretor, sem login,
-- altere o proprio status pelo tablet publico da entrada do escritorio.
-- Idempotente. O Lovable Cloud pode exigir execucao manual; nesse caso use
-- supabase/manual/INSTALL_ROLETA_LIVE_TABLET.sql.

CREATE OR REPLACE FUNCTION public.update_attendance_status_kiosk(
  _entry_id uuid,
  _status public.attendance_status
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  UPDATE public.attendance_entries e
  SET
    status = _status,
    draw_order = CASE WHEN _status = 'absent' THEN NULL ELSE e.draw_order END,
    updated_at = clock_timestamp()
  FROM public.attendance_days d
  WHERE e.id = _entry_id
    AND d.id = e.day_id
    AND d.attendance_date = today_sp
    AND d.closed_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro da roleta atual não encontrado.';
  END IF;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.update_attendance_status_kiosk(uuid, public.attendance_status)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_attendance_status_kiosk(uuid, public.attendance_status) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_attendance_status_kiosk(uuid, public.attendance_status)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_attendance_status_kiosk(uuid, public.attendance_status) TO anon, authenticated, service_role'; END IF; END $g$;
