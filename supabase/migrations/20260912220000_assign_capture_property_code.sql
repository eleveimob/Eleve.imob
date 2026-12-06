-- Atribui o código definitivo do imóvel às autorizações já assinadas.

ALTER TABLE public.capture_authorization_links
  ADD COLUMN IF NOT EXISTS assigned_property_code text,
  ADD COLUMN IF NOT EXISTS public_code text;

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_link_id uuid REFERENCES public.capture_authorization_links(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS property_captures_authorization_link_uidx
  ON public.property_captures(authorization_link_id)
  WHERE authorization_link_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.assign_capture_authorization_property_code(text, text);

CREATE FUNCTION public.assign_capture_authorization_property_code(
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
  link_submitted_at timestamptz;
  submitted_property_value numeric;
  normalized_code text := upper(trim(_property_code));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para atribuir o código do imóvel.';
  END IF;

  IF normalized_code IS NULL OR length(normalized_code) < 2 OR length(normalized_code) > 60 THEN
    RAISE EXCEPTION 'Informe um código entre 2 e 60 caracteres.';
  END IF;

  SELECT l.id, l.created_by, l.status, l.seller_broker_id, l.submitted_at
  INTO resolved_link_id, link_creator_id, link_status, responsible_broker_id, link_submitted_at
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

  UPDATE public.capture_authorization_links
  SET assigned_property_code = normalized_code
  WHERE id = resolved_link_id;

  UPDATE public.property_captures
  SET property_code = normalized_code
  WHERE authorization_link_id = resolved_link_id;

  IF NOT FOUND THEN
    SELECT s.property_value
    INTO submitted_property_value
    FROM public.capture_authorization_submissions s
    WHERE s.link_id = resolved_link_id;

    IF responsible_broker_id IS NULL OR submitted_property_value IS NULL THEN
      RAISE EXCEPTION 'Não foi possível criar a captação: faltam dados do corretor ou do imóvel.';
    END IF;

    INSERT INTO public.property_captures (
      broker_id, property_code, property_value, captured_at, notes, authorization_link_id
    ) VALUES (
      responsible_broker_id,
      normalized_code,
      submitted_property_value,
      coalesce(link_submitted_at, now())::date,
      'Registrado pela autorização preenchida pelo proprietário.',
      resolved_link_id
    );
  END IF;

  RETURN normalized_code;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.assign_capture_authorization_property_code(text, text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.assign_capture_authorization_property_code(text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.assign_capture_authorization_property_code(text, text) TO authenticated'; END IF; END $g$;

SELECT 'ATRIBUIÇÃO DE CÓDIGO DE IMÓVEL INSTALADA COM SUCESSO' AS resultado;
