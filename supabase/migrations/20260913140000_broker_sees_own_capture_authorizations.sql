-- Corretores devem ver o status ("Assinada") e o botão de atribuir código
-- da autorização das PRÓPRIAS captações, mesmo quando o link foi gerado por
-- outra pessoa (ex.: o gestor gerando em nome do corretor). Até aqui a
-- leitura só permitia is_admin() OR created_by = auth.uid(), então um
-- corretor definido como "corretor responsável" (seller_broker_id) sem ter
-- sido ele mesmo quem clicou em "Gerar link" ficava sem enxergar a própria
-- autorização. O gestor continua vendo tudo; um corretor nunca vê captações
-- de outro corretor.

-- Garante que a coluna e o bucket de assinatura do corretor existem, mesmo
-- que o script anterior (INSTALL_BROKER_SIGNATURE_PHONE_LINK_AND_FIFTY /
-- INSTALL_CAPTURE_AUTHORIZATION_LINKS) ainda não tenha sido executado — é
-- o que causava "Não foi possível gerar o PDF da autorização assinada." ao
-- clicar em "Baixar autorização": a leitura de brokers.authorization_signature_path
-- falhava porque a coluna não existia, e esse erro derrubava a geração do
-- PDF inteiro (já corrigido também no código, que agora trata essa
-- assinatura como opcional).
ALTER TABLE public.brokers
  ADD COLUMN IF NOT EXISTS authorization_signature_path text,
  ADD COLUMN IF NOT EXISTS authorization_signature_updated_at timestamptz;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('broker-authorization-signatures', 'broker-authorization-signatures', false, 2097152, ARRAY['image/png']::text[])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png']::text[];

DROP POLICY IF EXISTS "broker authorization signatures select" ON storage.objects;
CREATE POLICY "broker authorization signatures select" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures insert" ON storage.objects;
CREATE POLICY "broker authorization signatures insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures update" ON storage.objects;
CREATE POLICY "broker authorization signatures update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text))
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "broker authorization signatures delete" ON storage.objects;
CREATE POLICY "broker authorization signatures delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'broker-authorization-signatures' AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_broker_id()::text));

DROP POLICY IF EXISTS "capture authorization links strict read" ON public.capture_authorization_links;
CREATE POLICY "capture authorization links strict read"
ON public.capture_authorization_links
FOR SELECT
TO authenticated
USING (
  public.is_admin()
  OR created_by = auth.uid()
  OR seller_broker_id = public.current_broker_id()
);

DROP POLICY IF EXISTS "capture authorization submissions strict read" ON public.capture_authorization_submissions;
CREATE POLICY "capture authorization submissions strict read"
ON public.capture_authorization_submissions
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.capture_authorization_links l
    WHERE l.id = capture_authorization_submissions.link_id
      AND (
        public.is_admin()
        OR l.created_by = auth.uid()
        OR l.seller_broker_id = public.current_broker_id()
      )
  )
);

-- O corretor responsável também precisa poder cancelar e atribuir o código
-- do imóvel na própria captação, não só quem clicou em "Gerar link".

CREATE OR REPLACE FUNCTION public.cancel_capture_authorization_link(_link_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  link_creator_id uuid;
  link_seller_broker_id uuid;
  link_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para cancelar a autorização.';
  END IF;

  SELECT l.id, l.created_by, l.seller_broker_id, l.status
  INTO resolved_link_id, link_creator_id, link_seller_broker_id, link_status
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (
    public.is_admin()
    OR link_creator_id = auth.uid()
    OR link_seller_broker_id = public.current_broker_id()
  ) THEN
    RAISE EXCEPTION 'Você não tem permissão para cancelar esta autorização.';
  END IF;

  IF link_status <> 'pending' THEN
    RAISE EXCEPTION 'Somente autorizações pendentes podem ser canceladas.';
  END IF;

  UPDATE public.capture_authorization_links
  SET status = 'cancelled'
  WHERE id = resolved_link_id;

  RETURN true;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.cancel_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_capture_authorization_link(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.cancel_capture_authorization_link(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.cancel_capture_authorization_link(text) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.assign_capture_authorization_property_code(
  _link_id text,
  _property_code text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_link_id uuid;
  link_creator_id uuid;
  link_status text;
  responsible_broker_id uuid;
  link_seller_name text;
  link_submitted_at timestamptz;
  link_owner_id uuid;
  link_owner_conflict boolean;
  submitted_property_value numeric;
  normalized_code text := upper(trim(_property_code));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para atribuir o código do imóvel.';
  END IF;

  IF normalized_code IS NULL OR length(normalized_code) < 2 OR length(normalized_code) > 60 THEN
    RAISE EXCEPTION 'Informe um código entre 2 e 60 caracteres.';
  END IF;

  SELECT
    l.id, l.created_by, l.status, l.seller_broker_id, l.seller_name, l.submitted_at, l.owner_id, l.owner_conflict
  INTO
    resolved_link_id, link_creator_id, link_status, responsible_broker_id, link_seller_name, link_submitted_at, link_owner_id, link_owner_conflict
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (
    public.is_admin()
    OR link_creator_id = auth.uid()
    OR responsible_broker_id = public.current_broker_id()
  ) THEN
    RAISE EXCEPTION 'Você não tem permissão para atribuir código a esta autorização.';
  END IF;

  IF link_status <> 'submitted' THEN
    RAISE EXCEPTION 'O código só pode ser atribuído após a autorização ser assinada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.property_captures c
    WHERE upper(c.property_code) = normalized_code
      AND c.authorization_link_id IS DISTINCT FROM resolved_link_id
  ) THEN
    RAISE EXCEPTION 'Este código já está sendo utilizado por outro imóvel.';
  END IF;

  responsible_broker_id := coalesce(
    responsible_broker_id,
    public.resolve_capture_authorization_broker_id(link_creator_id, link_seller_name)
  );

  SELECT s.property_value
  INTO submitted_property_value
  FROM public.capture_authorization_submissions s
  WHERE s.link_id = resolved_link_id;

  IF responsible_broker_id IS NULL THEN
    RAISE EXCEPTION 'Não foi possível identificar o corretor responsável por esta autorização. Atualize o corretor no cadastro do link.';
  END IF;

  IF coalesce(submitted_property_value, 0) <= 0 THEN
    RAISE EXCEPTION 'Esta autorização não possui um valor de imóvel válido.';
  END IF;

  UPDATE public.capture_authorization_links
  SET
    assigned_property_code = normalized_code,
    seller_broker_id = responsible_broker_id
  WHERE id = resolved_link_id;

  UPDATE public.property_captures
  SET property_code = normalized_code
  WHERE authorization_link_id = resolved_link_id;

  IF NOT FOUND THEN
    INSERT INTO public.property_captures (
      broker_id, property_code, property_value, captured_at, notes, owner_id, authorization_link_id, owner_conflict
    ) VALUES (
      responsible_broker_id,
      normalized_code,
      submitted_property_value,
      coalesce(link_submitted_at, now())::date,
      'Registrado pela autorização preenchida pelo proprietário.',
      link_owner_id,
      resolved_link_id,
      coalesce(link_owner_conflict, false)
    );
  END IF;

  RETURN normalized_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.assign_capture_authorization_property_code(text, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.assign_capture_authorization_property_code(text, text) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.get_capture_authorization_conflicts(
  _link_id uuid
)
RETURNS TABLE (
  broker_id uuid,
  broker_name text,
  property_codes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link_owner_id uuid;
  responsible_broker_id uuid;
BEGIN
  SELECT l.owner_id, l.seller_broker_id
  INTO link_owner_id, responsible_broker_id
  FROM public.capture_authorization_links l
  WHERE l.id = _link_id
    AND (
      public.is_admin()
      OR l.created_by = auth.uid()
      OR l.seller_broker_id = public.current_broker_id()
    );

  IF link_owner_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT c.broker_id, b.name, array_agg(DISTINCT c.property_code ORDER BY c.property_code)
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  WHERE c.owner_id = link_owner_id
    AND c.authorization_link_id IS DISTINCT FROM _link_id
    AND c.broker_id <> responsible_broker_id
  GROUP BY c.broker_id, b.name
  ORDER BY b.name;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.get_capture_authorization_conflicts(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_capture_authorization_conflicts(uuid) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_capture_authorization_conflicts(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_capture_authorization_conflicts(uuid) TO authenticated'; END IF; END $g$;

SELECT 'CORRETOR RESPONSÁVEL AGORA VÊ E GERENCIA A PRÓPRIA AUTORIZAÇÃO' AS resultado;
