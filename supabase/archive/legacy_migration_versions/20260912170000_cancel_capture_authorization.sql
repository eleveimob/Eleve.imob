-- Permite ao corretor/gestor cancelar um link pendente.
-- O link continua registrado para auditoria, mas deixa de ser utilizável.

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.capture_authorization_links'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%pending%submitted%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.capture_authorization_links DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE public.capture_authorization_links
  ADD CONSTRAINT capture_authorization_links_status_check
  CHECK (status IN ('pending', 'submitted', 'cancelled'));

CREATE OR REPLACE FUNCTION public.cancel_capture_authorization_link(_link_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected_rows integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.';
  END IF;

  UPDATE public.capture_authorization_links
  SET status = 'cancelled'
  WHERE id = _link_id
    AND status = 'pending'
    AND (public.is_admin() OR created_by = auth.uid());

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_capture_authorization_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_capture_authorization_link(uuid) TO authenticated;

-- Links cancelados retornam seu status para que a página pública mostre
-- corretamente que a autorização foi desativada.
CREATE OR REPLACE FUNCTION public.get_public_capture_authorization_link(
  _id uuid
)
RETURNS TABLE (
  id uuid,
  status text,
  seller_name text,
  property_value numeric,
  expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.status, l.seller_name, l.property_value, l.expires_at
  FROM public.capture_authorization_links l
  WHERE l.id = _id;
$$;

REVOKE ALL ON FUNCTION public.get_public_capture_authorization_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(uuid) TO anon, authenticated;

SELECT 'CANCELAMENTO DE AUTORIZAÇÕES INSTALADO COM SUCESSO' AS resultado;
