-- ELEVE: receitas do financeiro PESSOAL, espelhando personal_expenses.
-- Sem isto, a aba Pessoal só registrava gastos e nunca calculava um saldo
-- (receitas - gastos) de verdade. Mesmo padrão de privacidade (is_admin()).

CREATE TABLE IF NOT EXISTS public.personal_incomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  income_date date NOT NULL DEFAULT current_date,
  category text NOT NULL,
  description text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_incomes_category_check
    CHECK (category IN (
      'salary', 'freelance', 'business_income', 'commission', 'rental_income',
      'dividends', 'interest', 'refund', 'gift_received', 'sale_of_goods',
      'thirteenth_salary', 'bonus', 'pension', 'other'
    ))
);

CREATE INDEX IF NOT EXISTS personal_incomes_date_idx
  ON public.personal_incomes(income_date DESC);

CREATE INDEX IF NOT EXISTS personal_incomes_category_idx
  ON public.personal_incomes(category, income_date DESC);

CREATE OR REPLACE FUNCTION public.touch_personal_income_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS personal_incomes_touch
ON public.personal_incomes;

CREATE TRIGGER personal_incomes_touch
BEFORE UPDATE ON public.personal_incomes
FOR EACH ROW
EXECUTE FUNCTION public.touch_personal_income_updated_at();

ALTER TABLE public.personal_incomes
ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.personal_incomes
TO authenticated;

GRANT ALL
ON public.personal_incomes
TO service_role;

DROP POLICY IF EXISTS "personal incomes arthur read"
ON public.personal_incomes;

CREATE POLICY "personal incomes arthur read"
ON public.personal_incomes
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "personal incomes arthur insert"
ON public.personal_incomes;

CREATE POLICY "personal incomes arthur insert"
ON public.personal_incomes
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "personal incomes arthur update"
ON public.personal_incomes;

CREATE POLICY "personal incomes arthur update"
ON public.personal_incomes
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "personal incomes arthur delete"
ON public.personal_incomes;

CREATE POLICY "personal incomes arthur delete"
ON public.personal_incomes
FOR DELETE
TO authenticated
USING (public.is_admin());

SELECT 'RECEITAS DO FINANCEIRO PESSOAL INSTALADAS COM SUCESSO' AS resultado;
