-- Endurecimento do livro financeiro após a revisão adversarial (18/11/2026):
-- 1) alvos de chave estrangeira (cartão, recorrência, lote, lançamento) precisam ser do MESMO dono (a checagem de FK ignora a RLS);
-- 2) limites de tamanho e coerência no banco (NOT VALID: valem para linhas novas, as antigas não são tocadas);
-- 3) revoga TRUNCATE, REFERENCES e TRIGGER das contas da API nessas tabelas (TRUNCATE ignora a RLS).

CREATE OR REPLACE FUNCTION public.finance_check_same_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  owner uuid;
BEGIN
  IF TG_TABLE_NAME = 'personal_expenses' OR TG_TABLE_NAME = 'personal_incomes' THEN
    owner := NEW.created_by;
    IF NEW.recurring_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_recurring r WHERE r.id = NEW.recurring_id AND r.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.import_batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_import_batches b WHERE b.id = NEW.import_batch_id AND b.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF TG_TABLE_NAME = 'personal_expenses' AND NEW.card_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_credit_cards c WHERE c.id = NEW.card_id AND c.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
  ELSE
    owner := NEW.user_id;
    IF NEW.expense_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_expenses e WHERE e.id = NEW.expense_id AND e.created_by = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.income_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_incomes i WHERE i.id = NEW.income_id AND i.created_by = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.import_batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_import_batches b WHERE b.id = NEW.import_batch_id AND b.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.finance_check_same_owner()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.finance_check_same_owner() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

DROP TRIGGER IF EXISTS finance_same_owner ON public.personal_expenses;
CREATE TRIGGER finance_same_owner BEFORE INSERT OR UPDATE OF card_id, recurring_id, import_batch_id ON public.personal_expenses FOR EACH ROW EXECUTE FUNCTION public.finance_check_same_owner();
DROP TRIGGER IF EXISTS finance_same_owner ON public.personal_incomes;
CREATE TRIGGER finance_same_owner BEFORE INSERT OR UPDATE OF recurring_id, import_batch_id ON public.personal_incomes FOR EACH ROW EXECUTE FUNCTION public.finance_check_same_owner();
DROP TRIGGER IF EXISTS finance_same_owner ON public.finance_reconciliation_items;
CREATE TRIGGER finance_same_owner BEFORE INSERT OR UPDATE OF expense_id, income_id, import_batch_id ON public.finance_reconciliation_items FOR EACH ROW EXECUTE FUNCTION public.finance_check_same_owner();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_sizes_check') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_sizes_check CHECK (char_length(description) <= 200 AND char_length(coalesce(notes, '')) <= 2000 AND char_length(coalesce(payment_method, '')) <= 40 AND char_length(coalesce(import_hash, '')) <= 64 AND due_date BETWEEN DATE '2000-01-01' AND DATE '2100-12-31') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_incomes_sizes_check') THEN
    ALTER TABLE public.personal_incomes ADD CONSTRAINT personal_incomes_sizes_check CHECK (char_length(description) <= 200 AND char_length(coalesce(notes, '')) <= 2000 AND char_length(coalesce(payment_method, '')) <= 40 AND char_length(coalesce(import_hash, '')) <= 64 AND due_date BETWEEN DATE '2000-01-01' AND DATE '2100-12-31') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_paid_coherent_check') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_paid_coherent_check CHECK ((status = 'paid') OR paid_date IS NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_incomes_paid_coherent_check') THEN
    ALTER TABLE public.personal_incomes ADD CONSTRAINT personal_incomes_paid_coherent_check CHECK ((status = 'paid') OR paid_date IS NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_installment_pair_check') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_installment_pair_check CHECK ((installment_no IS NULL) = (installment_total IS NULL)) NOT VALID;
  END IF;
END $$;

REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.personal_expenses, public.personal_incomes, public.finance_budgets, public.finance_goals, public.finance_settings,
  public.finance_credit_cards, public.finance_recurring, public.finance_category_budgets, public.finance_import_batches, public.finance_duplicate_dismissals, public.finance_reconciliation_items FROM authenticated, anon;
