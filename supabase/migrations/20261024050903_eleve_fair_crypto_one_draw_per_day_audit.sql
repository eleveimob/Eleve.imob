CREATE TABLE IF NOT EXISTS public.attendance_draw_audit (
 day_id uuid PRIMARY KEY REFERENCES public.attendance_days(id) ON DELETE CASCADE,
 drawn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 order_fingerprint text NOT NULL,
 eligible_count integer NOT NULL CHECK(eligible_count>0),
 performed_by uuid
);
ALTER TABLE public.attendance_draw_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS eleve_audit_admin_read ON public.attendance_draw_audit;
CREATE POLICY eleve_audit_admin_read ON public.attendance_draw_audit FOR SELECT TO authenticated USING ((SELECT public.is_admin()));
GRANT SELECT ON public.attendance_draw_audit TO authenticated;
REVOKE ALL ON public.attendance_draw_audit FROM anon;
CREATE OR REPLACE FUNCTION public._draw_attendance_order_core(_day_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 amount integer;
 signature text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(_day_id::text,0));
 PERFORM 1 FROM public.attendance_days WHERE id=_day_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Dia de atendimento não encontrado.'; END IF;
 IF EXISTS(SELECT 1 FROM public.attendance_draw_audit WHERE day_id=_day_id)
    OR EXISTS(SELECT 1 FROM public.attendance_days WHERE id=_day_id AND drawn_at IS NOT NULL)
    THEN RAISE EXCEPTION 'A roleta já foi sorteada hoje. Um novo sorteio alteraria a igualdade de chances.'; END IF;
 SELECT count(*) INTO amount FROM public.attendance_entries
   WHERE day_id=_day_id AND status<>'absent';
 IF amount=0 THEN RAISE EXCEPTION 'Selecione os corretores elegíveis.'; END IF;
 -- Cada UUID é obtido de um gerador criptográfico independente. Ordenar uma
 -- única vez evita favorecer alguém ao descartar permutações repetidas.
 WITH randomized AS (
 SELECT id,row_number() OVER(ORDER BY gen_random_uuid())::integer pos
 FROM public.attendance_entries WHERE day_id=_day_id AND status<>'absent'
 ) UPDATE public.attendance_entries e SET draw_order=r.pos
 FROM randomized r WHERE e.id=r.id;
 UPDATE public.attendance_entries SET draw_order=NULL WHERE day_id=_day_id AND status='absent';
 SELECT string_agg(e.broker_id::text,',' ORDER BY e.draw_order,e.broker_id)
 INTO signature FROM public.attendance_entries e
 WHERE e.day_id=_day_id AND e.status<>'absent';
 INSERT INTO public.attendance_draw_audit(day_id,order_fingerprint,eligible_count,performed_by)
 VALUES(_day_id,encode(extensions.digest(signature,'sha256'),'hex'),amount,auth.uid());
 UPDATE public.attendance_days SET drawn_at=clock_timestamp() WHERE id=_day_id;
END $$;
CREATE OR REPLACE FUNCTION public.draw_attendance_order(_day_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$ BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente gestor aprovado pode realizar sorteios.'; END IF;
 PERFORM public._draw_attendance_order_core(_day_id);
END $$;
DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public._draw_attendance_order_core(uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.draw_attendance_order(uuid) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.draw_attendance_order(uuid) TO authenticated'; END IF; END $g$;
