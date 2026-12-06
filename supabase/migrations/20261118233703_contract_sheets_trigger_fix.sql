-- Correção do gatilho da ficha de contrato: NEW.party_id só existe em contract_sheet_files (IF aninhado).
CREATE OR REPLACE FUNCTION public.contract_sheet_check_same_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.contract_sheets s WHERE s.id = NEW.sheet_id AND s.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'contract_sheet_files' THEN
    IF NEW.party_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.contract_sheet_parties p WHERE p.id = NEW.party_id AND p.user_id = NEW.user_id AND p.sheet_id = NEW.sheet_id
    ) THEN
      RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.contract_sheet_check_same_owner()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.contract_sheet_check_same_owner() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
