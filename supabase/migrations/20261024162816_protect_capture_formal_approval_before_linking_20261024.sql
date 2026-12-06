-- Proteger captação formal: o registro de uma venda pendente ainda não
-- autoriza redistribuir propriedade de captação, nem dados de terceiros.
CREATE OR REPLACE FUNCTION public.sync_sale_captors_to_existing_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- A associação financeira da venda permanece visível aos participantes.
  -- Atualizar captação oficial exige venda assinada e ato de gestor aprovado.
  IF NEW.status::text <> 'signed' OR NOT public.is_admin() THEN
    RETURN NEW;
  END IF;
  IF cardinality(NEW.captor_broker_ids)>0 AND NEW.property_code IS NOT NULL THEN
    UPDATE public.property_captures c
       SET co_broker_ids = (
          SELECT coalesce(array_agg(DISTINCT x),'{}'::uuid[])
          FROM unnest(coalesce(c.co_broker_ids,'{}'::uuid[]) || NEW.captor_broker_ids) x
          WHERE x <> c.broker_id AND x IS DISTINCT FROM c.fifty_broker_id
       ),updated_at=now()
      WHERE upper(trim(c.property_code))=upper(trim(NEW.property_code));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_sale_captors_to_capture ON public.sales;
CREATE TRIGGER trg_sync_sale_captors_to_capture
AFTER INSERT OR UPDATE OF captor_broker_ids,property_code,status
ON public.sales FOR EACH ROW EXECUTE FUNCTION public.sync_sale_captors_to_existing_capture();
DO $g$ BEGIN IF to_regprocedure('public.sync_sale_captors_to_existing_capture()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sync_sale_captors_to_existing_capture() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
