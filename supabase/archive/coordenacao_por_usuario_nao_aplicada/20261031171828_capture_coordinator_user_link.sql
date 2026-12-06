-- Coordenação é um vínculo administrativo da captação, separado dos participantes
-- que recebem crédito (broker_id, fifty_broker_id e co_broker_ids).
-- A referência usa o ID estável da conta. Não há FK propositalmente: a remoção de
-- uma conta de Auth não pode apagar/nulificar o histórico de uma captação já feita.

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS coordinator_user_id uuid,
  ADD COLUMN IF NOT EXISTS coordinator_name_snapshot text;

COMMENT ON COLUMN public.property_captures.coordinator_user_id IS
  'Conta aprovada de corretor que coordena a captação; não é participante nem recebe crédito financeiro.';
COMMENT ON COLUMN public.property_captures.coordinator_name_snapshot IS
  'Nome histórico preenchido exclusivamente pelo trigger a partir da conta coordenadora.';

CREATE INDEX IF NOT EXISTS property_captures_coordinator_user_idx
  ON public.property_captures (coordinator_user_id)
  WHERE coordinator_user_id IS NOT NULL;

-- Única regra de elegibilidade. Um coordenador de captação precisa ser uma conta
-- efetiva de corretor, aprovada, com Captações em modo de gestão e broker ativo.
CREATE OR REPLACE FUNCTION public.is_eligible_capture_coordinator(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(exists (
    SELECT 1
    FROM public.profiles p
    JOIN public.brokers b ON b.id = p.broker_id
    JOIN public.user_page_permissions permission
      ON permission.user_id = p.id
     AND permission.page_key = 'captures'
     AND permission.can_manage IS TRUE
    WHERE p.id = _user_id
      AND p.approved IS TRUE
      AND p.access_status = 'approved'
      AND p.assigned_role = 'corretor'
      AND b.active IS TRUE
      AND b.archived_at IS NULL
  ), false);
$$;

REVOKE ALL ON FUNCTION public.is_eligible_capture_coordinator(uuid) FROM PUBLIC, anon, authenticated;

-- A tela não recebe acesso à tabela profiles. Esta função retorna somente nome e
-- ID dos candidatos permitidos, para alguém que já tem gestão em Captações.
CREATE OR REPLACE FUNCTION public.capture_coordinator_candidates()
RETURNS TABLE (user_id uuid, full_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles actor
    WHERE actor.id = (SELECT auth.uid())
      AND actor.approved IS TRUE
      AND actor.access_status = 'approved'
      AND (public.is_admin() OR public.has_page_access('captures', true))
  ) THEN
    RAISE EXCEPTION 'Você não tem permissão para consultar coordenadores de captação.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id,
         coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(b.name), ''), 'Usuário sem nome')
  FROM public.profiles p
  JOIN public.brokers b ON b.id = p.broker_id
  WHERE public.is_eligible_capture_coordinator(p.id)
  ORDER BY coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(b.name), ''), 'Usuário sem nome'), p.id;
END;
$$;

REVOKE ALL ON FUNCTION public.capture_coordinator_candidates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_coordinator_candidates() TO authenticated;

-- Não confia na interface: valida a conta no INSERT e quando o vínculo muda.
-- Se uma conta sair depois, alterações normais na captação continuam possíveis e
-- preservam o ID/snapshot anterior para leitura histórica.
CREATE OR REPLACE FUNCTION public.guard_capture_coordinator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  coordinator_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id THEN
    NEW.coordinator_name_snapshot := OLD.coordinator_name_snapshot;
    RETURN NEW;
  END IF;

  IF NEW.coordinator_user_id IS NULL THEN
    NEW.coordinator_name_snapshot := NULL;
    RETURN NEW;
  END IF;

  IF NOT public.is_eligible_capture_coordinator(NEW.coordinator_user_id) THEN
    RAISE EXCEPTION 'A coordenação selecionada não é um captador ativo e habilitado.'
      USING ERRCODE = '23514';
  END IF;

  SELECT coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(b.name), ''), 'Usuário sem nome')
    INTO coordinator_name
  FROM public.profiles p
  JOIN public.brokers b ON b.id = p.broker_id
  WHERE p.id = NEW.coordinator_user_id;

  NEW.coordinator_name_snapshot := coordinator_name;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_capture_coordinator() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS property_captures_guard_coordinator ON public.property_captures;
CREATE TRIGGER property_captures_guard_coordinator
BEFORE INSERT OR UPDATE OF coordinator_user_id, coordinator_name_snapshot ON public.property_captures
FOR EACH ROW EXECUTE FUNCTION public.guard_capture_coordinator();

-- Auditoria segue o log de RBAC existente; o nome anterior/novo é preservado no
-- evento mesmo quando a conta vier a ser desativada ou removida depois.
CREATE OR REPLACE FUNCTION public.audit_capture_coordinator_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.coordinator_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.coordinator_user_id IS NOT DISTINCT FROM OLD.coordinator_user_id THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.rbac_audit_log (actor, action, target_user, target_broker, detail)
  VALUES (
    (SELECT auth.uid()),
    CASE
      WHEN TG_OP = 'INSERT' THEN 'capture_coordinator_assigned'
      WHEN NEW.coordinator_user_id IS NULL THEN 'capture_coordinator_removed'
      ELSE 'capture_coordinator_changed'
    END,
    coalesce(NEW.coordinator_user_id, OLD.coordinator_user_id),
    NEW.broker_id,
    jsonb_build_object(
      'capture_id', NEW.id,
      'property_code', NEW.property_code,
      'from_user_id', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.coordinator_user_id END,
      'from_name', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.coordinator_name_snapshot END,
      'to_user_id', NEW.coordinator_user_id,
      'to_name', NEW.coordinator_name_snapshot
    )
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_capture_coordinator_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS property_captures_audit_coordinator ON public.property_captures;
CREATE TRIGGER property_captures_audit_coordinator
AFTER INSERT OR UPDATE OF coordinator_user_id ON public.property_captures
FOR EACH ROW EXECUTE FUNCTION public.audit_capture_coordinator_change();

NOTIFY pgrst, 'reload schema';
