-- Os 70 contratos históricos já assinados permanecem inalterados.
-- Para novas assinaturas, exige documento persistido. Upload isolado não cria receita.
CREATE OR REPLACE FUNCTION public.rentals_require_signed_contract()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.status='signed'
     AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'signed') THEN
    IF NEW.contract_date IS NULL THEN
      RAISE EXCEPTION 'Informe a data real da assinatura do contrato.';
    END IF;
    IF nullif(trim(coalesce(NEW.contract_path,'')),'') IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.lead_documents d
         WHERE d.id = NEW.lead_document_id AND d.kind = 'contract'
           AND nullif(trim(d.storage_path),'') IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'Anexe o contrato assinado antes de confirmar a locação.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rentals_require_signed_contract ON public.rentals;
CREATE TRIGGER rentals_require_signed_contract
BEFORE INSERT OR UPDATE OF status ON public.rentals FOR EACH ROW
EXECUTE FUNCTION public.rentals_require_signed_contract();
DO $g$ BEGIN IF to_regprocedure('public.rentals_require_signed_contract()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.rentals_require_signed_contract() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
