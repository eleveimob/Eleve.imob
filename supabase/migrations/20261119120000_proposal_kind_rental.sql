-- Proposta de locação: purchase_proposals ganha o tipo (compra | locação) e os campos de locação. Aditivo e idempotente.
-- Propostas existentes continuam 'compra'. A proposta que chega pelo link de locação é marcada por gatilho (o motor de assinatura
-- proposal_link_finish não é alterado). Locação não entra no VGV nem nos rankings de venda (a tela filtra por tipo).
ALTER TABLE public.purchase_proposals
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'compra',
  ADD COLUMN IF NOT EXISTS rent_value numeric,
  ADD COLUMN IF NOT EXISTS lease_months integer,
  ADD COLUMN IF NOT EXISTS guarantee text,
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS administration text,
  ADD COLUMN IF NOT EXISTS rental_id uuid REFERENCES public.rentals(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_proposals_kind_check') THEN
    ALTER TABLE public.purchase_proposals ADD CONSTRAINT purchase_proposals_kind_check CHECK (kind IN ('compra', 'locacao'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_proposals_rental_fields_check') THEN
    ALTER TABLE public.purchase_proposals ADD CONSTRAINT purchase_proposals_rental_fields_check CHECK (
      (rent_value IS NULL OR (rent_value > 0 AND rent_value < 1e9))
      AND (lease_months IS NULL OR lease_months BETWEEN 1 AND 120)
      AND (guarantee IS NULL OR guarantee IN ('caucao', 'fiador', 'seguro_fianca', 'titulo_capitalizacao', 'sem_garantia'))
      AND (administration IS NULL OR administration IN ('com', 'sem'))
      AND (kind = 'locacao' OR (rent_value IS NULL AND rental_id IS NULL))
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS purchase_proposals_kind_idx ON public.purchase_proposals (kind, proposal_date DESC);

-- Proposta que veio de um link de locação: marca o tipo e move o valor para o aluguel (o link já grava valor e prazo na submissão).
CREATE OR REPLACE FUNCTION public.proposal_link_mark_rental()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE offer jsonb; months integer;
BEGIN
  IF NEW.kind IS DISTINCT FROM 'rental' OR NEW.proposal_id IS NULL OR OLD.proposal_id IS NOT NULL THEN RETURN NEW; END IF;
  SELECT s.form -> 'offer' INTO offer FROM public.proposal_link_submissions s WHERE s.link_id = NEW.id ORDER BY s.submitted_at DESC LIMIT 1;
  BEGIN months := nullif(offer ->> 'term_months', '')::integer; EXCEPTION WHEN others THEN months := NULL; END;
  IF months IS NOT NULL AND months NOT BETWEEN 1 AND 120 THEN months := NULL; END IF;
  UPDATE public.purchase_proposals
     SET kind = 'locacao', rent_value = offered_value, offered_value = NULL, down_payment = NULL, lease_months = months
   WHERE id = NEW.proposal_id AND kind = 'compra' AND offered_value > 0 AND offered_value < 1e9;
  RETURN NEW;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_mark_rental()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_mark_rental() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

DROP TRIGGER IF EXISTS proposal_link_mark_rental ON public.proposal_links;
CREATE TRIGGER proposal_link_mark_rental AFTER UPDATE OF proposal_id ON public.proposal_links
  FOR EACH ROW EXECUTE FUNCTION public.proposal_link_mark_rental();
