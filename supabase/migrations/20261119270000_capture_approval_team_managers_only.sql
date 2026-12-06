-- Aprovação de captações: só o gerente e o subgerente da equipe do corretor decidem e são avisados (o gestor/admin não decide nem recebe o pedido).
--  * Corretor sem equipe ativa (ninguém para aprovar) e captação do próprio gerente/gestor entram já aprovadas, para não ficar pedido sem aprovador.
--  * O gestor continua podendo corrigir uma captação já aprovada sem que ela volte para a fila.

CREATE OR REPLACE FUNCTION public.capture_has_team_approver(_broker_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.management_team_members m
    JOIN public.management_teams t ON t.id = m.team_id AND t.active
    WHERE m.broker_id = _broker_id
      AND ((t.manager_broker_id IS NOT NULL AND t.manager_broker_id <> _broker_id)
        OR (t.sub_manager_broker_id IS NOT NULL AND t.sub_manager_broker_id <> _broker_id))
  )
$$;
DO $g$ BEGIN IF to_regprocedure('public.capture_has_team_approver(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.capture_has_team_approver(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.capture_has_team_approver(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.capture_has_team_approver(uuid) TO authenticated, service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.can_decide_capture(_broker_id uuid, _fifty_broker_id uuid DEFAULT NULL::uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  me uuid;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  me := public.current_broker_id();
  IF me IS NOT NULL AND (_broker_id = me OR _fifty_broker_id = me) THEN RETURN false; END IF;
  RETURN public.eleve_is_team_manager('captures', true) AND _broker_id = ANY (public.eleve_team_broker_ids());
END;
$$;

CREATE OR REPLACE FUNCTION public.property_captures_approval_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  can_approve boolean;
  counting_changed boolean;
BEGIN
  IF coalesce(current_setting('eleve.capture_rpc', true), '') = 'on' THEN RETURN NEW; END IF;

  can_approve := public.can_decide_capture(NEW.broker_id, NEW.fifty_broker_id);

  IF TG_OP = 'INSERT' THEN
    IF uid IS NULL THEN
      NEW.approval_status := coalesce(nullif(NEW.approval_status, ''), 'pending');
      IF NEW.approval_status <> 'pending' AND NEW.decided_at IS NULL THEN NEW.decided_at := now(); END IF;
    ELSIF NEW.broker_id IS NOT NULL AND (
        (public.current_broker_id() IS NOT DISTINCT FROM NEW.broker_id AND (public.is_admin(uid) OR public.eleve_role() IN ('gestor', 'gerente')))
        OR NOT public.capture_has_team_approver(NEW.broker_id)
      ) THEN
      NEW.approval_status := 'approved'; NEW.decided_by := uid; NEW.decided_at := now(); NEW.rejection_reason := NULL;
    ELSE
      NEW.approval_status := 'pending'; NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.rejection_reason := NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
     OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason THEN
    IF uid IS NOT NULL OR coalesce(current_setting('eleve.capture_sync', true), '') <> 'on' THEN
      RAISE EXCEPTION 'A aprovação da captação só muda pelo fluxo oficial (gerente da equipe do corretor).';
    END IF;
  END IF;

  counting_changed := NEW.broker_id IS DISTINCT FROM OLD.broker_id OR NEW.fifty_broker_id IS DISTINCT FROM OLD.fifty_broker_id
    OR NEW.is_fifty IS DISTINCT FROM OLD.is_fifty OR NEW.co_broker_ids IS DISTINCT FROM OLD.co_broker_ids
    OR NEW.property_code IS DISTINCT FROM OLD.property_code OR NEW.property_value IS DISTINCT FROM OLD.property_value
    OR NEW.captured_at IS DISTINCT FROM OLD.captured_at;
  IF OLD.approval_status = 'approved' AND counting_changed AND NOT can_approve AND NOT public.is_admin(uid)
     AND coalesce(current_setting('eleve.capture_sync', true), '') <> 'on' THEN
    NEW.approval_status := 'pending'; NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.rejection_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_capture(_capture_id uuid, _decision text, _reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
    RAISE EXCEPTION 'Somente o gerente ou subgerente da equipe do corretor decide esta captação.';
  END IF;
  old_status := cap.approval_status;
  IF old_status <> 'pending' THEN RAISE EXCEPTION 'Esta captação já foi decidida.'; END IF;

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
$$;

CREATE OR REPLACE FUNCTION public.capture_approval_push_targets()
RETURNS TABLE(event text, capture_id uuid, user_id uuid, property_code text, broker_name text, status text, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 'pending'::text, c.id, pr.id, c.property_code, b.name, c.approval_status, NULL::text
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  JOIN public.management_team_members m ON m.broker_id = c.broker_id
  JOIN public.management_teams mt ON mt.id = m.team_id AND mt.active
  JOIN public.profiles pr ON pr.approved AND pr.assigned_role = 'gerente'
       AND pr.broker_id IN (mt.manager_broker_id, mt.sub_manager_broker_id) AND pr.broker_id <> c.broker_id
  WHERE c.approval_status = 'pending' AND c.created_at > now() - interval '72 hours'
  UNION ALL
  SELECT 'decided'::text, c.id, pr.id, c.property_code, b.name, c.approval_status, c.rejection_reason
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  JOIN public.profiles pr ON pr.broker_id = c.broker_id AND pr.approved
  WHERE c.approval_status IN ('approved', 'rejected') AND c.decided_by IS NOT NULL AND c.decided_by <> pr.id
    AND c.decided_at > now() - interval '72 hours';
$$;
