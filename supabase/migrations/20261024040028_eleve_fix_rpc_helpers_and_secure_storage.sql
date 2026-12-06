-- Correções incrementais após importar o backup ELEVE. Não remove registros.
ALTER TABLE public.attendance_days ADD COLUMN IF NOT EXISTS closed_reason text;

CREATE OR REPLACE FUNCTION public.attendance_local_date()
RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE OR REPLACE FUNCTION public.close_expired_attendance_days()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE affected integer := 0;
BEGIN
  UPDATE public.attendance_days
  SET closed_at = COALESCE(closed_at, ((attendance_date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')),
      closed_reason = COALESCE(closed_reason, 'midnight')
  WHERE attendance_date < public.attendance_local_date() AND closed_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_capture_authorization_broker_id(_created_by uuid, _seller_name text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE chosen uuid;
BEGIN
 SELECT p.broker_id INTO chosen FROM public.profiles p
 JOIN public.brokers b ON b.id = p.broker_id AND b.active
 WHERE p.id = _created_by LIMIT 1;
 IF chosen IS NOT NULL THEN RETURN chosen; END IF;
 SELECT b.id INTO chosen FROM public.brokers b WHERE b.active
 AND lower(trim(b.name)) = lower(trim(coalesce(_seller_name,'')))
 ORDER BY b.created_at LIMIT 1;
 RETURN chosen;
END $$;

-- Os antigos SEC DEFINER vieram do backup sem checagens de administrador.
-- Impedir que um papel autenticado chame a gravação privilegiada sem aprovação.
DO $protect$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef(to_regprocedure('public.save_broker_complete(uuid,jsonb,jsonb)'))
 INTO definition;
 IF position('-- Acesso sem autenticação solicitado temporariamente.' in definition) > 0 THEN
   EXECUTE replace(
     definition,
     '-- Acesso sem autenticação solicitado temporariamente.',
     E'IF NOT public.is_admin() THEN RAISE EXCEPTION ''Somente administrador autenticado pode salvar corretores.''; END IF;'
   );
 ELSIF position('Somente administrador autenticado pode salvar corretores.' in definition) = 0
   AND position('public.is_admin()' in definition) = 0 THEN
   RAISE EXCEPTION 'Função de corretores divergente do backup; revisão necessária.';
 END IF;

 SELECT pg_get_functiondef(to_regprocedure('public.get_today_attendance_snapshot()'))
 INTO definition;
 IF position('IF NOT public.is_admin() THEN' in definition) = 0 THEN
   IF position('BEGIN' || chr(10) || '  PERFORM public.close_expired_attendance_days();' in definition) = 0 THEN
     RAISE EXCEPTION 'Função do painel de presença divergente; revisão necessária.';
   END IF;
   EXECUTE replace(
     definition,
     'BEGIN' || chr(10) || '  PERFORM public.close_expired_attendance_days();',
     E'BEGIN\n  IF NOT public.is_admin() THEN RAISE EXCEPTION ''Acesso restrito ao administrador.''; END IF;\n  PERFORM public.close_expired_attendance_days();'
   );
 END IF;
END $protect$;

-- Funções internas não devem ficar acessíveis pela Data API.
DO $g$ BEGIN IF to_regprocedure('public.attendance_local_date()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.attendance_local_date() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.close_expired_attendance_days()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.close_expired_attendance_days() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.resolve_capture_authorization_broker_id(uuid,text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.resolve_capture_authorization_broker_id(uuid,text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_broker_complete(uuid,jsonb,jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.save_broker_complete(uuid,jsonb,jsonb) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_today_attendance_snapshot()') IS NOT NULL THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.get_today_attendance_snapshot() FROM PUBLIC,anon'; END IF; END $g$;

-- Aplicar somente autorizações de RPC revisadas; nunca EXECUTE ON ALL FUNCTIONS.
DO $grant$
DECLARE fn record;
BEGIN
 FOR fn IN
   SELECT p.oid::regprocedure signature
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public'
   AND p.proname = ANY(ARRAY[
     'admin_delete_broker','admin_delete_user','assign_capture_authorization_property_code',
     'authorize_financial_payment','cancel_capture_authorization_link',
     'create_broker_signature_link','draw_attendance_order','ensure_document_library',
     'generate_attendance_order','generate_financial_authorization',
     'get_capture_authorization_conflicts','get_today_attendance_snapshot',
     'link_user_to_broker','manager_broker_birthdays_today','manager_broker_birthdays_upcoming',
     'ranking_summary','register_financial_payment','reset_financial_payment',
     'restore_attendance_entry','review_user_access','save_broker_authorization_signature_path',
     'save_broker_complete','update_attendance_status','update_my_account_avatar',
     'my_financial_results','my_ranking_position','my_receivables_forecast',
     'attendance_monthly_report_json'
   ])
 LOOP
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',fn.signature);
 END LOOP;
END $grant$;

-- Buckets existentes no código da aplicação: privados, protegidos por RLS.
INSERT INTO storage.buckets(id,name,public,file_size_limit)
VALUES
('dreamar-documents','dreamar-documents',false,52428800),
('capture-authorizations','capture-authorizations',false,26214400),
('broker-authorization-signatures','broker-authorization-signatures',false,5242880),
('system-backups','system-backups',false,52428800)
ON CONFLICT(id) DO NOTHING;

-- Cada mutação de arquivos privados exige uma conta administradora real.
DROP POLICY IF EXISTS eleve_staff_private_files_select ON storage.objects;
CREATE POLICY eleve_staff_private_files_select ON storage.objects FOR SELECT TO authenticated
USING(bucket_id IN ('dreamar-documents','capture-authorizations','broker-authorization-signatures','system-backups') AND (SELECT public.is_admin()));

DROP POLICY IF EXISTS eleve_staff_private_files_insert ON storage.objects;
CREATE POLICY eleve_staff_private_files_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id IN ('dreamar-documents','capture-authorizations','broker-authorization-signatures','system-backups') AND (SELECT public.is_admin()));

DROP POLICY IF EXISTS eleve_staff_private_files_update ON storage.objects;
CREATE POLICY eleve_staff_private_files_update ON storage.objects FOR UPDATE TO authenticated
USING(bucket_id IN ('dreamar-documents','capture-authorizations','broker-authorization-signatures','system-backups') AND (SELECT public.is_admin()))
WITH CHECK(bucket_id IN ('dreamar-documents','capture-authorizations','broker-authorization-signatures','system-backups') AND (SELECT public.is_admin()));

DROP POLICY IF EXISTS eleve_staff_private_files_delete ON storage.objects;
CREATE POLICY eleve_staff_private_files_delete ON storage.objects FOR DELETE TO authenticated
USING(bucket_id IN ('dreamar-documents','capture-authorizations','broker-authorization-signatures','system-backups') AND (SELECT public.is_admin()));
