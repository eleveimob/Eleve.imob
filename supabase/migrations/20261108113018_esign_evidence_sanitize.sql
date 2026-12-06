-- Revisão independente: selfie e foto do documento só valem como evidência (e como base do nível "avançada") se forem
-- imagens de verdade. Quando não eram exigidas, esign_sign gravava qualquer texto enviado pelo signatário.
CREATE OR REPLACE FUNCTION public.esign_sanitize_evidence()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'signed' AND OLD.status IS DISTINCT FROM 'signed' THEN
    IF NEW.selfie_jpg IS NOT NULL AND (NEW.selfie_jpg !~ '^data:image/(jpeg|png);base64,[A-Za-z0-9+/=]{100,}$' OR length(NEW.selfie_jpg) > 900000) THEN NEW.selfie_jpg := NULL; END IF;
    IF NEW.doc_front IS NOT NULL AND (NEW.doc_front !~ '^data:image/(jpeg|png);base64,[A-Za-z0-9+/=]{100,}$' OR length(NEW.doc_front) > 1500000) THEN NEW.doc_front := NULL; END IF;
    IF NEW.doc_back IS NOT NULL AND (NEW.doc_back !~ '^data:image/(jpeg|png);base64,[A-Za-z0-9+/=]{100,}$' OR length(NEW.doc_back) > 1500000) THEN NEW.doc_back := NULL; END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS esign_sanitize_evidence_trg ON public.esign_signers;
CREATE TRIGGER esign_sanitize_evidence_trg BEFORE UPDATE ON public.esign_signers FOR EACH ROW EXECUTE FUNCTION public.esign_sanitize_evidence();
DO $g$ BEGIN IF to_regprocedure('public.esign_sanitize_evidence()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_sanitize_evidence() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

-- Consulta pública por hash sem varredura completa.
CREATE INDEX IF NOT EXISTS esign_documents_final_sha_idx ON public.esign_documents (final_sha256) WHERE final_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS esign_documents_original_sha_idx ON public.esign_documents (original_sha256);
