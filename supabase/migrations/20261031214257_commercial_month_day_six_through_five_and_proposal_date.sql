-- Corte de competência comercial: vendas e captações de 06 a 05.
-- Locações e datas financeiras de recebimento mantêm mês-calendário.
CREATE OR REPLACE FUNCTION public.commercial_competence(_occurred_on date)
RETURNS date LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO ''
AS $$ SELECT date_trunc('month',_occurred_on - interval '5 days')::date $$;
DO $g$ BEGIN IF to_regprocedure('public.commercial_competence(date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.commercial_competence(date) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.commercial_competence(date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.commercial_competence(date) TO authenticated'; END IF; END $g$;

ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS proposal_date date;
COMMENT ON COLUMN public.sales.proposal_date IS
'Data real da proposta comercial. Para novos cadastros, a competência da venda vem desta data; a coluna sale_date segue igual para compatibilidade com relatórios legados.';
COMMENT ON COLUMN public.sales.sale_date IS
'Data que determina a competência comercial da venda (data da proposta nos cadastros novos). Dias 1 a 5 integram o mês comercial anterior.';

-- Os registros históricos NÃO são reescritos: não se pode inventar a data da proposta.
-- Clientes legados que só enviam sale_date continuam compatíveis.
CREATE OR REPLACE FUNCTION public.sync_sale_proposal_as_commercial_date()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.proposal_date IS NULL THEN
      NEW.proposal_date := NEW.sale_date;
    ELSE
      NEW.sale_date := NEW.proposal_date;
    END IF;
  ELSE
    IF NEW.proposal_date IS DISTINCT FROM OLD.proposal_date THEN
      IF NEW.proposal_date IS NULL THEN
        RAISE EXCEPTION 'A data da proposta não pode ser apagada.';
      END IF;
      NEW.sale_date := NEW.proposal_date;
    ELSIF NEW.sale_date IS DISTINCT FROM OLD.sale_date THEN
      -- Atualizações legadas da data atualizam igualmente a data da proposta.
      NEW.proposal_date := NEW.sale_date;
    END IF;
  END IF;
  IF NEW.sale_date IS NULL THEN
    RAISE EXCEPTION 'Informe a data da proposta.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sync_sale_proposal_as_commercial_date ON public.sales;
CREATE TRIGGER sync_sale_proposal_as_commercial_date
BEFORE INSERT OR UPDATE OF sale_date,proposal_date ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.sync_sale_proposal_as_commercial_date();
DO $g$ BEGIN IF to_regprocedure('public.sync_sale_proposal_as_commercial_date()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sync_sale_proposal_as_commercial_date() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
CREATE INDEX IF NOT EXISTS sales_commercial_competence_idx ON public.sales (public.commercial_competence(sale_date))
WHERE status = 'signed';
CREATE INDEX IF NOT EXISTS property_captures_commercial_competence_idx
ON public.property_captures (public.commercial_competence(captured_at));
