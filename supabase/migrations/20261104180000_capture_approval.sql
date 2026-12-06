-- Captações só contam depois da aprovação do gerente (ou do gestor).
--  * property_captures ganha approval_status (pending | approved | rejected), quem decidiu, quando e o motivo da recusa;
--  * a decisão só acontece pela RPC decide_capture (gerente da equipe do corretor ou gestor; nunca o próprio corretor);
--  * um gatilho de proteção impede mudar o status por UPDATE direto e devolve a captação aprovada para pendente quando um campo
--    que afeta a contagem é alterado por quem não é aprovador;
--  * trilha de auditoria em capture_approval_audit;
--  * todas as funções SQL que contam captações passam a considerar só as aprovadas;
--  * as 511 captações já existentes ficam APROVADAS (registrado na auditoria), então rankings, metas e resultados atuais não mudam.
-- Aditivo e idempotente. Realtime ligado na tabela para o pop-up do gerente (o Realtime respeita o RLS).

/* ------------------------------------------------------------------------- 1. Colunas */

ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved';
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS decided_by uuid;
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'property_captures_approval_status_check') THEN
    ALTER TABLE public.property_captures ADD CONSTRAINT property_captures_approval_status_check CHECK (approval_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS property_captures_pending_idx ON public.property_captures (broker_id, created_at DESC) WHERE approval_status = 'pending';
CREATE INDEX IF NOT EXISTS property_captures_approved_date_idx ON public.property_captures (captured_at) WHERE approval_status = 'approved';

/* ------------------------------------------------------------------------- 2. Auditoria */

CREATE TABLE IF NOT EXISTS public.capture_approval_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('registered', 'approved', 'rejected', 'reset_to_pending', 'backfill_approved')),
  from_status text,
  to_status text NOT NULL,
  actor_user_id uuid,
  actor_role text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS capture_approval_audit_capture_idx ON public.capture_approval_audit (capture_id, created_at DESC);
ALTER TABLE public.capture_approval_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS capture_approval_audit_read ON public.capture_approval_audit;
CREATE POLICY capture_approval_audit_read ON public.capture_approval_audit FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.property_captures c
      WHERE c.id = capture_approval_audit.capture_id
        AND (
          (public.eleve_is_team_manager('captures') AND c.broker_id = ANY (public.eleve_team_broker_ids()))
          OR c.broker_id = public.eleve_approved_broker_id()
        )
    )
  );
REVOKE ALL ON public.capture_approval_audit FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.capture_approval_audit FROM authenticated;

/* ------------------------------------------------------------------------- 3. Captações antigas: aprovadas, com registro */

INSERT INTO public.capture_approval_audit (capture_id, event, from_status, to_status, actor_user_id, actor_role, reason)
SELECT c.id, 'backfill_approved', NULL, 'approved', NULL, 'sistema', 'Captação anterior ao fluxo de aprovação: aprovada automaticamente na migração.'
FROM public.property_captures c
WHERE c.approval_status = 'approved'
  AND NOT EXISTS (SELECT 1 FROM public.capture_approval_audit a WHERE a.capture_id = c.id);

UPDATE public.property_captures SET decided_at = coalesce(decided_at, created_at) WHERE approval_status = 'approved' AND decided_at IS NULL;

-- A partir daqui, quem não é aprovador cria captações pendentes (o gatilho decide caso a caso).
ALTER TABLE public.property_captures ALTER COLUMN approval_status SET DEFAULT 'pending';

/* ------------------------------------------------------------------------- 4. Quem pode decidir */

CREATE OR REPLACE FUNCTION public.can_decide_capture(_broker_id uuid, _fifty_broker_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
  me uuid;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  IF public.is_admin(uid) THEN RETURN true; END IF;
  me := public.current_broker_id();
  -- Ninguém aprova a própria captação (nem a que divide em Fifty consigo).
  IF me IS NOT NULL AND (_broker_id = me OR _fifty_broker_id = me) THEN RETURN false; END IF;
  RETURN public.eleve_is_team_manager('captures', true) AND _broker_id = ANY (public.eleve_team_broker_ids());
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.can_decide_capture(uuid, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_decide_capture(uuid, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_decide_capture(uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_decide_capture(uuid, uuid) TO authenticated'; END IF; END $g$;

/* ------------------------------------------------------------------------- 5. Gatilho de proteção (mesmo padrão do financial_payments_guard) */

CREATE OR REPLACE FUNCTION public.property_captures_approval_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
  can_approve boolean;
  counting_changed boolean;
BEGIN
  -- A RPC oficial (e as sincronizações internas autorizadas) passam direto.
  IF coalesce(current_setting('eleve.capture_rpc', true), '') = 'on' THEN RETURN NEW; END IF;

  can_approve := public.can_decide_capture(NEW.broker_id, NEW.fifty_broker_id);

  IF TG_OP = 'INSERT' THEN
    IF uid IS NULL THEN
      -- Sistema (serviço, importação, assinatura pública do proprietário): vale o que veio; sem valor, fica pendente.
      NEW.approval_status := coalesce(nullif(NEW.approval_status, ''), 'pending');
      IF NEW.approval_status <> 'pending' AND NEW.decided_at IS NULL THEN NEW.decided_at := now(); END IF;
    ELSIF can_approve THEN
      NEW.approval_status := 'approved'; NEW.decided_by := uid; NEW.decided_at := now(); NEW.rejection_reason := NULL;
    ELSE
      NEW.approval_status := 'pending'; NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.rejection_reason := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE direto: o estado de aprovação não muda por aqui.
  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
     OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason THEN
    IF uid IS NOT NULL OR coalesce(current_setting('eleve.capture_sync', true), '') <> 'on' THEN
      RAISE EXCEPTION 'A aprovação da captação só muda pelo fluxo oficial (gerente da equipe ou gestor).';
    END IF;
  END IF;

  -- Campo que afeta a contagem mudou numa captação aprovada, por quem não é aprovador: volta para pendente.
  counting_changed := NEW.broker_id IS DISTINCT FROM OLD.broker_id OR NEW.fifty_broker_id IS DISTINCT FROM OLD.fifty_broker_id
    OR NEW.is_fifty IS DISTINCT FROM OLD.is_fifty OR NEW.co_broker_ids IS DISTINCT FROM OLD.co_broker_ids
    OR NEW.property_code IS DISTINCT FROM OLD.property_code OR NEW.property_value IS DISTINCT FROM OLD.property_value
    OR NEW.captured_at IS DISTINCT FROM OLD.captured_at;
  IF OLD.approval_status = 'approved' AND counting_changed AND NOT can_approve
     AND coalesce(current_setting('eleve.capture_sync', true), '') <> 'on' THEN
    NEW.approval_status := 'pending'; NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.rejection_reason := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS property_captures_approval_guard ON public.property_captures;
CREATE TRIGGER property_captures_approval_guard BEFORE INSERT OR UPDATE ON public.property_captures
  FOR EACH ROW EXECUTE FUNCTION public.property_captures_approval_guard();

-- Auditoria automática do registro e do retorno para pendente (as decisões são auditadas pela própria RPC).
CREATE OR REPLACE FUNCTION public.property_captures_approval_audit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF coalesce(current_setting('eleve.capture_rpc', true), '') = 'on' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.capture_approval_audit (capture_id, event, from_status, to_status, actor_user_id, actor_role, reason)
    VALUES (NEW.id, 'registered', NULL, NEW.approval_status, auth.uid(), public.eleve_role(),
            CASE WHEN NEW.approval_status = 'approved' THEN 'Registrada por quem também aprova.' ELSE 'Aguardando aprovação.' END);
  ELSIF NEW.approval_status = 'pending' AND OLD.approval_status = 'approved' THEN
    INSERT INTO public.capture_approval_audit (capture_id, event, from_status, to_status, actor_user_id, actor_role, reason)
    VALUES (NEW.id, 'reset_to_pending', 'approved', 'pending', auth.uid(), public.eleve_role(), 'Campo que afeta a contagem foi alterado.');
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS property_captures_approval_audit ON public.property_captures;
CREATE TRIGGER property_captures_approval_audit AFTER INSERT OR UPDATE ON public.property_captures
  FOR EACH ROW EXECUTE FUNCTION public.property_captures_approval_audit();

/* ------------------------------------------------------------------------- 6. RPC de decisão */

CREATE OR REPLACE FUNCTION public.decide_capture(_capture_id uuid, _decision text, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
  cap public.property_captures%ROWTYPE;
  old_status text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Acesso negado.'; END IF;
  IF _decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Decisão inválida.'; END IF;
  IF _decision = 'rejected' AND char_length(btrim(coalesce(_reason, ''))) < 3 THEN RAISE EXCEPTION 'Informe o motivo da recusa.'; END IF;

  SELECT * INTO cap FROM public.property_captures WHERE id = _capture_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Captação não encontrada.'; END IF;
  IF NOT public.can_decide_capture(cap.broker_id, cap.fifty_broker_id) THEN
    RAISE EXCEPTION 'Somente o gerente da equipe do corretor ou o gestor decide esta captação.';
  END IF;
  old_status := cap.approval_status;
  IF old_status <> 'pending' AND NOT public.is_admin(uid) THEN RAISE EXCEPTION 'Esta captação já foi decidida.'; END IF;
  IF old_status = _decision THEN RETURN jsonb_build_object('id', cap.id, 'status', old_status, 'changed', false); END IF;

  PERFORM set_config('eleve.capture_rpc', 'on', true);
  UPDATE public.property_captures
     SET approval_status = _decision, decided_by = uid, decided_at = now(),
         rejection_reason = CASE WHEN _decision = 'rejected' THEN btrim(_reason) ELSE NULL END
   WHERE id = _capture_id;
  PERFORM set_config('eleve.capture_rpc', 'off', true);

  INSERT INTO public.capture_approval_audit (capture_id, event, from_status, to_status, actor_user_id, actor_role, reason)
  VALUES (_capture_id, _decision, old_status, _decision, uid, public.eleve_role(), CASE WHEN _decision = 'rejected' THEN btrim(_reason) ELSE NULL END);

  RETURN jsonb_build_object('id', _capture_id, 'status', _decision, 'changed', true);
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.decide_capture(uuid, text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.decide_capture(uuid, text, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.decide_capture(uuid, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.decide_capture(uuid, text, text) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.decide_captures_batch(_capture_ids uuid[], _decision text, _reason text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  one uuid;
  changed integer := 0;
  res jsonb;
BEGIN
  IF coalesce(cardinality(_capture_ids), 0) = 0 OR cardinality(_capture_ids) > 200 THEN RAISE EXCEPTION 'Selecione de 1 a 200 captações.'; END IF;
  FOREACH one IN ARRAY _capture_ids LOOP
    res := public.decide_capture(one, _decision, _reason);
    IF (res ->> 'changed')::boolean THEN changed := changed + 1; END IF;
  END LOOP;
  RETURN changed;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.decide_captures_batch(uuid[], text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.decide_captures_batch(uuid[], text, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.decide_captures_batch(uuid[], text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.decide_captures_batch(uuid[], text, text) TO authenticated'; END IF; END $g$;

/* ------------------------------------------------------------------------- 7. Funções de contagem: só aprovadas */

DO $$
DECLARE
  item record;
  def text;
  newdef text;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('manager_broker_detail', 'FROM public.property_captures x WHERE x.captured_at', 'FROM public.property_captures x WHERE x.approval_status = ''approved'' AND x.captured_at'),
      ('manager_team_overview', 'FROM public.property_captures x, period p WHERE x.captured_at', 'FROM public.property_captures x, period p WHERE x.approval_status = ''approved'' AND x.captured_at'),
      ('my_festa_champions_progress', 'where c.captured_at between v_campaign.starts_on', 'where c.approval_status = ''approved'' and c.captured_at between v_campaign.starts_on'),
      ('preview_ranking_prize', 'where extract(year from public.commercial_competence(c.captured_at))::integer = _year', 'where c.approval_status = ''approved'' and extract(year from public.commercial_competence(c.captured_at))::integer = _year'),
      ('my_receivables_forecast', 'WHERE lower(trim(c.property_code)) = lower(trim(s.property_code))', 'WHERE c.approval_status = ''approved'' AND lower(trim(c.property_code)) = lower(trim(s.property_code))')
    ) AS t(fname, old_text, new_text)
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = item.fname LIMIT 1;
    IF def IS NULL THEN RAISE EXCEPTION 'Função % não encontrada.', item.fname; END IF;
    IF position(item.new_text IN def) > 0 THEN CONTINUE; END IF; -- já ajustada
    newdef := replace(def, item.old_text, item.new_text);
    IF newdef = def THEN RAISE EXCEPTION 'Trecho a ajustar não encontrado em %.', item.fname; END IF;
    EXECUTE newdef;
  END LOOP;
END $$;

-- A sincronização de captadores a partir de uma venda não conta como edição do corretor (não devolve a captação para pendente).
DO $$
DECLARE
  def text;
  newdef text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'sync_sale_captors_to_existing_capture' LIMIT 1;
  IF def IS NULL OR position('eleve.capture_sync' IN def) > 0 THEN RETURN; END IF;
  newdef := replace(def, 'UPDATE public.property_captures c', 'PERFORM set_config(''eleve.capture_sync'', ''on'', true);' || chr(10) || '    UPDATE public.property_captures c');
  IF newdef = def THEN RAISE EXCEPTION 'Trecho a ajustar não encontrado em sync_sale_captors_to_existing_capture.'; END IF;
  EXECUTE newdef;
END $$;

/* ------------------------------------------------------------------------- 8. Realtime (pop-up do gerente; respeita o RLS) */

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'property_captures') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.property_captures;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
