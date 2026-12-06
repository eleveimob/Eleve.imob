-- ELEVE: controle financeiro PESSOAL, separado do financeiro da operação.
-- Mesmo modelo do financial_expenses (categoria fixa + CHECK), tabela própria para
-- nunca misturar gastos pessoais no resultado líquido da empresa. Acesso restrito
-- à conta principal, mesmo padrão de privacidade do módulo Financeiro.

CREATE TABLE IF NOT EXISTS public.personal_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT current_date,
  category text NOT NULL,
  description text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_expenses_category_check
    CHECK (category IN (
      'housing', 'condo_fee', 'energy', 'water', 'gas', 'internet_phone',
      'groceries', 'dining', 'transport', 'vehicle', 'health', 'health_insurance',
      'education', 'clothing', 'personal_care', 'subscriptions', 'leisure',
      'travel', 'pets', 'gifts', 'credit_card', 'loans', 'insurance', 'taxes',
      'investments', 'home_maintenance', 'other'
    ))
);

CREATE INDEX IF NOT EXISTS personal_expenses_date_idx
  ON public.personal_expenses(expense_date DESC);

CREATE INDEX IF NOT EXISTS personal_expenses_category_idx
  ON public.personal_expenses(category, expense_date DESC);

CREATE OR REPLACE FUNCTION public.touch_personal_expense_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS personal_expenses_touch
ON public.personal_expenses;

CREATE TRIGGER personal_expenses_touch
BEFORE UPDATE ON public.personal_expenses
FOR EACH ROW
EXECUTE FUNCTION public.touch_personal_expense_updated_at();

ALTER TABLE public.personal_expenses
ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.personal_expenses
TO authenticated;

GRANT ALL
ON public.personal_expenses
TO service_role;

DROP POLICY IF EXISTS "personal expenses arthur read"
ON public.personal_expenses;

CREATE POLICY "personal expenses arthur read"
ON public.personal_expenses
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "personal expenses arthur insert"
ON public.personal_expenses;

CREATE POLICY "personal expenses arthur insert"
ON public.personal_expenses
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "personal expenses arthur update"
ON public.personal_expenses;

CREATE POLICY "personal expenses arthur update"
ON public.personal_expenses
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "personal expenses arthur delete"
ON public.personal_expenses;

CREATE POLICY "personal expenses arthur delete"
ON public.personal_expenses
FOR DELETE
TO authenticated
USING (public.is_admin());

SELECT 'FINANCEIRO PESSOAL INSTALADO COM SUCESSO' AS resultado;
