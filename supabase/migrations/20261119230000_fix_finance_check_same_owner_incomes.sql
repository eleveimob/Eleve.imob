-- Corrige um erro que impedia gravar QUALQUER receita pessoal: a condição "tabela = despesas E NEW.card_id" não curto-circuita no plpgsql e
-- NEW.card_id não existe em personal_incomes (erro 42703). Agora o teste de cartão só roda para despesas. Mesma regra, mesmos atributos.
CREATE OR REPLACE FUNCTION public.finance_check_same_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  owner uuid;
BEGIN
  IF TG_TABLE_NAME = 'personal_expenses' OR TG_TABLE_NAME = 'personal_incomes' THEN
    owner := NEW.created_by;
    IF NEW.recurring_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_recurring r WHERE r.id = NEW.recurring_id AND r.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.import_batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_import_batches b WHERE b.id = NEW.import_batch_id AND b.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF TG_TABLE_NAME = 'personal_expenses' THEN
      IF NEW.card_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_credit_cards c WHERE c.id = NEW.card_id AND c.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    END IF;
  ELSE
    owner := NEW.user_id;
    IF NEW.expense_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_expenses e WHERE e.id = NEW.expense_id AND e.created_by = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.income_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_incomes i WHERE i.id = NEW.income_id AND i.created_by = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
    IF NEW.import_batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.finance_import_batches b WHERE b.id = NEW.import_batch_id AND b.user_id = owner) THEN RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN NEW;
END $function$;
