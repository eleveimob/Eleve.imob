-- Garante que toda autorização enviada por link e assinada pelo proprietário
-- seja registrada automaticamente em "Imóveis captados".

ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_link_id uuid REFERENCES public.capture_authorization_links(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS property_captures_authorization_link_uidx
  ON public.property_captures(authorization_link_id)
  WHERE authorization_link_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_signed_capture_authorization_to_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  submission public.capture_authorization_submissions%ROWTYPE;
  generated_property_code text;
BEGIN
  IF NEW.status <> 'submitted' OR NEW.seller_broker_id IS NULL THEN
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
    NEW.seller_broker_id,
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

DROP TRIGGER IF EXISTS sync_signed_capture_authorization_to_capture ON public.capture_authorization_links;
CREATE TRIGGER sync_signed_capture_authorization_to_capture
AFTER INSERT OR UPDATE OF status, submitted_at
ON public.capture_authorization_links
FOR EACH ROW
EXECUTE FUNCTION public.sync_signed_capture_authorization_to_capture();

-- Inclui também autorizações já assinadas antes da instalação desta rotina.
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
  link.seller_broker_id,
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
WHERE link.status = 'submitted'
  AND link.seller_broker_id IS NOT NULL
  AND coalesce(submission.property_value, 0) > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.property_captures AS capture
    WHERE capture.authorization_link_id = link.id
  );

DO $g$ BEGIN IF to_regprocedure('public.sync_signed_capture_authorization_to_capture()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sync_signed_capture_authorization_to_capture() FROM PUBLIC'; END IF; END $g$;

SELECT 'AUTORIZAÇÕES ASSINADAS SINCRONIZADAS COM IMÓVEIS CAPTADOS' AS resultado;
