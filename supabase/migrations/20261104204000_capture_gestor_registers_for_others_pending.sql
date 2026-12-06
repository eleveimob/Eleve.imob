-- Captação registrada por gestor em nome de OUTRO corretor deixa de nascer aprovada: fica pendente e aparece na fila do gerente da equipe
-- (e do gestor), como qualquer outra. Só nasce aprovada quando quem registra é o próprio dono da captação e já pode aprová-la
-- (ex.: o gestor que tem cadastro de corretor e registra no próprio nome). Aditivo e idempotente: só troca a função do gatilho.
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
    ELSIF can_approve AND public.current_broker_id() IS NOT DISTINCT FROM NEW.broker_id AND NEW.broker_id IS NOT NULL THEN
      -- Aprovador registrando a própria captação.
      NEW.approval_status := 'approved'; NEW.decided_by := uid; NEW.decided_at := now(); NEW.rejection_reason := NULL;
    ELSE
      -- Qualquer outro caso, inclusive gestor registrando para outro corretor: espera a decisão do gerente da equipe ou do gestor.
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
