-- Corrige 20261119120000: sem usuário logado (assinatura pelo link) eleve_role() vale 'corretor' e a guarda de status
-- bloqueava a marcação da proposta de locação. A guarda passa a aceitar a marca de transação 'eleve.proposal_kind_mark',
-- que só o gatilho SECURITY DEFINER liga (set_config não é exposto pela API). O gatilho nunca derruba a assinatura do cliente.
CREATE OR REPLACE FUNCTION public.guard_broker_proposal_status_update()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF public.eleve_role() IN ('corretor','broker') AND coalesce(current_setting('eleve.proposal_kind_mark', true), '') <> 'on' THEN
    IF (to_jsonb(NEW) - 'status' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'updated_at') THEN
      RAISE EXCEPTION 'O corretor só pode alterar o status da proposta por esta operação.';
    END IF;
  END IF;
  IF NEW.status='aceita' AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.lead_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.lead_documents d
       WHERE d.lead_id = NEW.lead_id AND d.kind = 'owner_signed_proposal'
     ) THEN
    RAISE EXCEPTION 'Anexe a proposta assinada pelo proprietário ao lead antes de aceitar.';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.proposal_link_mark_rental()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE offer jsonb; months integer;
BEGIN
  IF NEW.kind IS DISTINCT FROM 'rental' OR NEW.proposal_id IS NULL OR OLD.proposal_id IS NOT NULL THEN RETURN NEW; END IF;
  BEGIN
    SELECT s.form -> 'offer' INTO offer FROM public.proposal_link_submissions s WHERE s.link_id = NEW.id ORDER BY s.submitted_at DESC LIMIT 1;
    BEGIN months := nullif(offer ->> 'term_months', '')::integer; EXCEPTION WHEN others THEN months := NULL; END;
    IF months IS NOT NULL AND months NOT BETWEEN 1 AND 120 THEN months := NULL; END IF;
    PERFORM set_config('eleve.proposal_kind_mark', 'on', true);
    UPDATE public.purchase_proposals
       SET kind = 'locacao', rent_value = offered_value, offered_value = NULL, down_payment = NULL, lease_months = months
     WHERE id = NEW.proposal_id AND kind = 'compra' AND offered_value > 0 AND offered_value < 1e9;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'proposal_link_mark_rental: %', SQLERRM;
  END;
  PERFORM set_config('eleve.proposal_kind_mark', 'off', true);
  RETURN NEW;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_mark_rental()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_mark_rental() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
