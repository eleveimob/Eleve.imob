ALTER TABLE public.attendance_draw_audit
 ADD COLUMN IF NOT EXISTS eligible_fingerprint text,
 ADD COLUMN IF NOT EXISTS algorithm text NOT NULL DEFAULT 'pgcrypto_gen_random_uuid_v1';

CREATE OR REPLACE FUNCTION public._draw_attendance_order_core(_day_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 amount integer;
 eligible_signature text;
 drawn_signature text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(_day_id::text,0));
 PERFORM 1 FROM public.attendance_days WHERE id=_day_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Dia de atendimento não encontrado.'; END IF;
 IF EXISTS (SELECT 1 FROM public.attendance_draw_audit WHERE day_id=_day_id)
    OR EXISTS (SELECT 1 FROM public.attendance_days WHERE id=_day_id AND drawn_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Sorteio já registrado neste dia; um novo sorteio poderia comprometer a igualdade de chances.';
 END IF;
 SELECT count(*)::integer,string_agg(e.broker_id::text,',' ORDER BY e.broker_id)
 INTO amount,eligible_signature
 FROM public.attendance_entries e
 WHERE e.day_id=_day_id AND e.status<>'absent';
 IF amount=0 THEN RAISE EXCEPTION 'Não há corretores elegíveis.'; END IF;
 -- Um único sorteio com uma chave criptograficamente aleatória independente por elegível.
 WITH shuffled AS (
   SELECT id,row_number() OVER(ORDER BY gen_random_uuid())::integer AS new_position
   FROM public.attendance_entries WHERE day_id=_day_id AND status<>'absent'
 )
 UPDATE public.attendance_entries e SET draw_order=s.new_position
 FROM shuffled s WHERE e.id=s.id;
 UPDATE public.attendance_entries SET draw_order=NULL WHERE day_id=_day_id AND status='absent';
 SELECT string_agg(e.broker_id::text,',' ORDER BY e.draw_order,e.broker_id)
 INTO drawn_signature FROM public.attendance_entries e
 WHERE e.day_id=_day_id AND e.status<>'absent';
 INSERT INTO public.attendance_draw_audit
  (day_id,eligible_fingerprint,order_fingerprint,eligible_count,performed_by,algorithm)
 VALUES
  (_day_id,encode(extensions.digest(eligible_signature,'sha256'),'hex'),
   encode(extensions.digest(drawn_signature,'sha256'),'hex'),amount,(SELECT auth.uid()),'pgcrypto_gen_random_uuid_v1');
 UPDATE public.attendance_days SET drawn_at=clock_timestamp() WHERE id=_day_id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public._draw_attendance_order_core(uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public._draw_attendance_order_core(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public._draw_attendance_order_core(uuid) TO postgres'; END IF; END $g$;
