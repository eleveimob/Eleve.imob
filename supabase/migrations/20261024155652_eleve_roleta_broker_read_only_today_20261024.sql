CREATE OR REPLACE FUNCTION public.get_today_attendance_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  resolved_day_id uuid;
  today_sp date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.user_page_permissions perm ON perm.user_id=p.id
    WHERE p.id=(SELECT auth.uid())
      AND p.approved IS TRUE AND p.access_status='approved'
      AND perm.page_key='attendance'
  )) THEN
    RAISE EXCEPTION 'Acesso à roleta não autorizado.';
  END IF;
  -- Somente o gestor pode executar manutenção em leitura da roleta.
  IF public.is_admin() THEN
    PERFORM public.close_expired_attendance_days();
  END IF;


  SELECT d.id
  INTO resolved_day_id
  FROM public.attendance_days d
  WHERE d.attendance_date = today_sp
    AND d.closed_at IS NULL
  LIMIT 1;

  IF resolved_day_id IS NULL THEN
    RETURN jsonb_build_object(
      'day', NULL,
      'entries', '[]'::jsonb,
      'history', '[]'::jsonb
    );
  END IF;

  RETURN jsonb_build_object(
    'day',
      (
        SELECT jsonb_build_object(
          'id', d.id,
          'attendance_date', d.attendance_date,
          'drawn_at', d.drawn_at,
          'closed_at', d.closed_at
        )
        FROM public.attendance_days d
        WHERE d.id = resolved_day_id
      ),

    'entries',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', e.id,
              'day_id', e.day_id,
              'broker_id', e.broker_id,
              'broker_name', b.name,
              'photo_url', b.photo_url,
              'draw_order', e.draw_order,
              'status', e.status,
              'updated_at', e.updated_at
            )
            ORDER BY
              CASE WHEN e.status = 'absent' THEN 1 ELSE 0 END,
              e.draw_order NULLS LAST,
              e.updated_at DESC
          )
          FROM public.attendance_entries e
          JOIN public.brokers b ON b.id=e.broker_id
          WHERE e.day_id = resolved_day_id
        ),
        '[]'::jsonb
      ),

    'history',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', h.id,
              'entry_id', h.entry_id,
              'status', h.status,
              'changed_at', h.changed_at,
              'event_kind', h.event_kind
            )
            ORDER BY h.changed_at DESC
          )
          FROM public.attendance_status_history h
          JOIN public.attendance_entries e
            ON e.id = h.entry_id
          JOIN public.attendance_days d
            ON d.id = e.day_id
          WHERE e.day_id = resolved_day_id
            AND d.attendance_date = today_sp
            AND (h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date = d.attendance_date
        ),
        '[]'::jsonb
      )
  );
END;
$function$;
-- Corretor aprovado tem leitura da página sem direito de gerenciar.
INSERT INTO public.user_page_permissions (user_id,page_key,can_manage)
SELECT id,'attendance',false FROM public.profiles
WHERE assigned_role='corretor' AND approved IS TRUE AND access_status='approved'
ON CONFLICT (user_id,page_key) DO UPDATE SET can_manage=false,updated_at=now();

DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_today_attendance_snapshot() FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_today_attendance_snapshot() TO authenticated'; END IF; END $g$;
