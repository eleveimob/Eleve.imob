-- Corrige autorizações antigas que foram enviadas sem o ID do corretor.
-- O corretor é recuperado pelo usuário que criou o link ou pelo nome salvo no link.

CREATE OR REPLACE FUNCTION public.resolve_capture_authorization_broker_id(
  _created_by uuid,
  _seller_name text
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_broker_id uuid;
BEGIN
  SELECT p.broker_id
  INTO resolved_broker_id
  FROM public.profiles p
  JOIN public.brokers b ON b.id = p.broker_id AND b.active = true
  WHERE p.id = _created_by
  LIMIT 1;

  IF resolved_broker_id IS NOT NULL THEN
    RETURN resolved_broker_id;
  END IF;

  SELECT b.id
  INTO resolved_broker_id
  FROM public.brokers b
  WHERE b.active = true
    AND lower(trim(b.name)) = lower(trim(coalesce(_seller_name, '')))
  ORDER BY b.created_at
  LIMIT 1;

  RETURN resolved_broker_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_signed_capture_authorization_to_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  submission public.capture_authorization_submissions%ROWTYPE;
  generated_property_code text;
  resolved_broker_id uuid;
BEGIN
  IF NEW.status <> 'submitted' THEN
    RETURN NEW;
  END IF;

  resolved_broker_id := coalesce(
    NEW.seller_broker_id,
    public.resolve_capture_authorization_broker_id(NEW.created_by, NEW.seller_name)
  );

  IF resolved_broker_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO submission
  FROM public.capture_authorization_submissions
  WHERE link_id = NEW.id
  LIMIT 1;

  IF NOT FOUND OR coalesce(submission.property_value, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  generated_property_code := coalesce(
    nullif(trim(NEW.assigned_property_code), ''),
    'CAP-' || to_char(coalesce(NEW.submitted_at, submission.submitted_at, now()), 'YYYY') || '-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 8))
  );

  UPDATE public.capture_authorization_links
  SET seller_broker_id = resolved_broker_id
  WHERE id = NEW.id
    AND seller_broker_id IS NULL;

  INSERT INTO public.property_captures (
    broker_id,
    property_code,
    property_value,
    captured_at,
    notes,
    owner_id,
    authorization_link_id,
    owner_conflict
  ) VALUES (
    resolved_broker_id,
    generated_property_code,
    submission.property_value,
    coalesce(NEW.submitted_at, submission.submitted_at, now())::date,
    'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.',
    NEW.owner_id,
    NEW.id,
    coalesce(NEW.owner_conflict, false)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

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
    l.id,
    l.created_by,
    l.status,
    l.seller_broker_id,
    l.seller_name,
    l.submitted_at,
    l.owner_id,
    l.owner_conflict
  INTO
    resolved_link_id,
    link_creator_id,
    link_status,
    responsible_broker_id,
    link_seller_name,
    link_submitted_at,
    link_owner_id,
    link_owner_conflict
  FROM public.capture_authorization_links l
  WHERE l.id::text = trim(_link_id)
     OR (l.public_code IS NOT NULL AND l.public_code = upper(trim(_link_id)))
  LIMIT 1
  FOR UPDATE;

  IF resolved_link_id IS NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.';
  END IF;

  IF NOT (public.is_admin() OR link_creator_id = auth.uid()) THEN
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
      broker_id,
      property_code,
      property_value,
      captured_at,
      notes,
      owner_id,
      authorization_link_id,
      owner_conflict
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

-- Recupera em lote as autorizações assinadas antigas que ainda não possuem captação.
INSERT INTO public.property_captures (
  broker_id,
  property_code,
  property_value,
  captured_at,
  notes,
  owner_id,
  authorization_link_id,
  owner_conflict
)
SELECT
  resolved.broker_id,
  coalesce(
    nullif(trim(link.assigned_property_code), ''),
    'CAP-' || to_char(coalesce(link.submitted_at, submission.submitted_at, now()), 'YYYY') || '-' || upper(substr(replace(link.id::text, '-', ''), 1, 8))
  ),
  submission.property_value,
  coalesce(link.submitted_at, submission.submitted_at, now())::date,
  'Registrado automaticamente pela autorização preenchida e assinada pelo proprietário.',
  link.owner_id,
  link.id,
  coalesce(link.owner_conflict, false)
FROM public.capture_authorization_links AS link
JOIN public.capture_authorization_submissions AS submission ON submission.link_id = link.id
CROSS JOIN LATERAL (
  SELECT coalesce(
    link.seller_broker_id,
    public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name)
  ) AS broker_id
) AS resolved
WHERE link.status = 'submitted'
  AND resolved.broker_id IS NOT NULL
  AND coalesce(submission.property_value, 0) > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.property_captures AS capture
    WHERE capture.authorization_link_id = link.id
  );

UPDATE public.capture_authorization_links AS link
SET seller_broker_id = public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name)
WHERE link.seller_broker_id IS NULL
  AND public.resolve_capture_authorization_broker_id(link.created_by, link.seller_name) IS NOT NULL;

DO $g$ BEGIN IF to_regprocedure('public.resolve_capture_authorization_broker_id(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.resolve_capture_authorization_broker_id(uuid, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sync_signed_capture_authorization_to_capture()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sync_signed_capture_authorization_to_capture() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.assign_capture_authorization_property_code(text, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.assign_capture_authorization_property_code(text, text) TO authenticated'; END IF; END $g$;

SELECT 'CORRETOR RESPONSÁVEL RECUPERADO E CAPTAÇÕES ANTIGAS SINCRONIZADAS' AS resultado;
