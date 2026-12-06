-- A Coordenação da venda é administrativa: não integra broker_id, Fifty,
-- captadores, gerentes, comissão, ranking ou qualquer rateio monetário.
-- A fonte única, quando houver captação, é property_captures. A venda guarda
-- um snapshot para leitura e auditoria mesmo se a conta coordenadora sair depois.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS capture_id uuid,
  ADD COLUMN IF NOT EXISTS coordinator_user_id uuid,
  ADD COLUMN IF NOT EXISTS coordinator_name_snapshot text,
  ADD COLUMN IF NOT EXISTS coordinator_overridden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS coordinator_override_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_capture_id_fkey'
      AND conrelid = 'public.sales'::regclass
  ) THEN
    ALTER TABLE public.sales
      ADD CONSTRAINT sales_capture_id_fkey
      FOREIGN KEY (capture_id) REFERENCES public.property_captures(id) ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS sales_capture_id_idx ON public.sales (capture_id)
  WHERE capture_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS sales_coordinator_user_idx ON public.sales (coordinator_user_id)
  WHERE coordinator_user_id IS NOT NULL;

COMMENT ON COLUMN public.sales.capture_id IS
  'Captação de origem. Propostas preservam o vínculo existente purchase_proposals.sale_id; leads não são duplicados em vendas.';
COMMENT ON COLUMN public.sales.coordinator_user_id IS
  'Conta coordenadora, nunca participante de comissão/ranking. Sem FK para preservar histórico.';
COMMENT ON COLUMN public.sales.coordinator_overridden IS
  'Somente gestor pode divergir intencionalmente da coordenação da captação; exige motivo auditável.';

-- Normaliza o código sem depender de funções externas e impede apontar uma venda
-- para a captação de outro imóvel. Assim, uma alteração de código não deixa uma
-- coordenação herdada silenciosamente de uma captação diferente.
CREATE OR REPLACE FUNCTION public.guard_sale_coordinator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  capture_row public.property_captures%ROWTYPE;
  coordinator_name text;
  actor_is_admin boolean := public.is_admin();
BEGIN
  IF NEW.capture_id IS NULL THEN
    IF NEW.coordinator_overridden THEN
      RAISE EXCEPTION 'Uma venda sem captação não pode marcar exceção de coordenação.'
        USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id THEN
      NEW.coordinator_name_snapshot := OLD.coordinator_name_snapshot;
      NEW.coordinator_override_reason := NULL;
      RETURN NEW;
    END IF;

    IF NEW.coordinator_user_id IS NULL THEN
      NEW.coordinator_name_snapshot := NULL;
      NEW.coordinator_override_reason := NULL;
      RETURN NEW;
    END IF;

    IF NOT public.is_eligible_capture_coordinator(NEW.coordinator_user_id) THEN
      RAISE EXCEPTION 'A coordenação selecionada não é um captador ativo e habilitado.'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT c.* INTO capture_row
    FROM public.property_captures c
    WHERE c.id = NEW.capture_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A captação vinculada não existe.' USING ERRCODE = '23503';
    END IF;

    IF upper(btrim(capture_row.property_code)) <> upper(btrim(NEW.property_code)) THEN
      RAISE EXCEPTION 'A captação vinculada pertence a outro código de imóvel.'
        USING ERRCODE = '23514';
    END IF;

    -- O corretor só pode vincular a própria captação (ou sua parceria Fifty).
    -- O gestor mantém a visão integral já prevista pelas políticas existentes.
    IF NOT actor_is_admin
       AND capture_row.broker_id IS DISTINCT FROM public.current_broker_id()
       AND capture_row.fifty_broker_id IS DISTINCT FROM public.current_broker_id() THEN
      RAISE EXCEPTION 'Você não pode vincular uma venda à captação de outro corretor.'
        USING ERRCODE = '42501';
    END IF;

    -- Sem exceção explícita, a captação é a única fonte de verdade.
    IF NOT NEW.coordinator_overridden THEN
      NEW.coordinator_user_id := capture_row.coordinator_user_id;
      NEW.coordinator_name_snapshot := capture_row.coordinator_name_snapshot;
      NEW.coordinator_override_reason := NULL;
      RETURN NEW;
    END IF;

    IF NOT actor_is_admin THEN
      RAISE EXCEPTION 'Somente o gestor pode alterar manualmente a coordenação herdada.'
        USING ERRCODE = '42501';
    END IF;

    IF char_length(btrim(coalesce(NEW.coordinator_override_reason, ''))) < 5 THEN
      RAISE EXCEPTION 'Informe o motivo da alteração manual de coordenação.'
        USING ERRCODE = '23514';
    END IF;

    NEW.coordinator_override_reason := btrim(NEW.coordinator_override_reason);

    IF NEW.coordinator_user_id IS NULL THEN
      NEW.coordinator_name_snapshot := NULL;
      RETURN NEW;
    END IF;

    IF NOT public.is_eligible_capture_coordinator(NEW.coordinator_user_id) THEN
      RAISE EXCEPTION 'A coordenação selecionada não é um captador ativo e habilitado.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(b.name), ''), 'Usuário sem nome')
    INTO coordinator_name
  FROM public.profiles p
  JOIN public.brokers b ON b.id = p.broker_id
  WHERE p.id = NEW.coordinator_user_id;

  NEW.coordinator_name_snapshot := coordinator_name;
  IF NOT NEW.coordinator_overridden THEN
    NEW.coordinator_override_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_sale_coordinator() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sales_guard_coordinator ON public.sales;
CREATE TRIGGER sales_guard_coordinator
BEFORE INSERT OR UPDATE OF capture_id, coordinator_user_id, coordinator_name_snapshot,
  coordinator_overridden, coordinator_override_reason, property_code ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.guard_sale_coordinator();

-- O log contém ator e data (created_at do rbac_audit_log), origem e motivo. Não
-- há alterações monetárias; participantes de venda seguem nos seus campos atuais.
CREATE OR REPLACE FUNCTION public.audit_sale_coordinator_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND NEW.capture_id IS NULL
     AND NEW.coordinator_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.capture_id IS NOT DISTINCT FROM OLD.capture_id
     AND NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id
     AND NEW.coordinator_overridden IS NOT DISTINCT FROM OLD.coordinator_overridden
     AND NEW.coordinator_override_reason IS NOT DISTINCT FROM OLD.coordinator_override_reason THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.rbac_audit_log (actor, action, target_user, target_broker, detail)
  VALUES (
    (SELECT auth.uid()),
    CASE
      WHEN TG_OP = 'INSERT' THEN 'sale_coordination_assigned'
      WHEN NEW.coordinator_overridden THEN 'sale_coordinator_overridden'
      WHEN NEW.capture_id IS DISTINCT FROM OLD.capture_id THEN 'sale_capture_link_changed'
      WHEN NEW.coordinator_user_id IS NULL THEN 'sale_coordinator_removed'
      ELSE 'sale_coordinator_changed'
    END,
    coalesce(NEW.coordinator_user_id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.coordinator_user_id END),
    NEW.broker_id,
    jsonb_build_object(
      'sale_id', NEW.id,
      'property_code', NEW.property_code,
      'capture_id', NEW.capture_id,
      'from_capture_id', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.capture_id END,
      'from_user_id', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.coordinator_user_id END,
      'from_name', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.coordinator_name_snapshot END,
      'to_user_id', NEW.coordinator_user_id,
      'to_name', NEW.coordinator_name_snapshot,
      'overridden', NEW.coordinator_overridden,
      'override_reason', NEW.coordinator_override_reason
    )
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_sale_coordinator_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sales_audit_coordinator ON public.sales;
CREATE TRIGGER sales_audit_coordinator
AFTER INSERT OR UPDATE OF capture_id, coordinator_user_id, coordinator_overridden,
  coordinator_override_reason ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.audit_sale_coordinator_change();

-- Alterar a coordenação na captação atualiza somente as vendas que continuam
-- herdando dela. Exceções manuais permanecem explícitas e auditáveis.
CREATE OR REPLACE FUNCTION public.sync_sales_from_capture_coordinator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id
     AND NEW.coordinator_name_snapshot IS NOT DISTINCT FROM OLD.coordinator_name_snapshot THEN
    RETURN NEW;
  END IF;

  UPDATE public.sales
  SET coordinator_user_id = NEW.coordinator_user_id,
      coordinator_name_snapshot = NEW.coordinator_name_snapshot,
      coordinator_overridden = false,
      coordinator_override_reason = NULL
  WHERE capture_id = NEW.id
    AND coordinator_overridden IS FALSE;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_sales_from_capture_coordinator() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS property_captures_sync_sale_coordinator ON public.property_captures;
CREATE TRIGGER property_captures_sync_sale_coordinator
AFTER UPDATE OF coordinator_user_id, coordinator_name_snapshot ON public.property_captures
FOR EACH ROW EXECUTE FUNCTION public.sync_sales_from_capture_coordinator();

NOTIFY pgrst, 'reload schema';
