-- ELEVE: custos mensais operacionais do módulo Financeiro.
-- Somente a conta principal arthur.barcellos@live.com possui acesso.

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = _user_id
      AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  );
$$;

CREATE TABLE IF NOT EXISTS public.financial_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT current_date,
  category text NOT NULL,
  description text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_expenses_category_check
    CHECK (category IN ('rent', 'coffee', 'energy', 'water', 'stationery', 'cleaning', 'varied'))
);

CREATE INDEX IF NOT EXISTS financial_expenses_date_idx
  ON public.financial_expenses(expense_date DESC);

CREATE INDEX IF NOT EXISTS financial_expenses_category_idx
  ON public.financial_expenses(category, expense_date DESC);

CREATE OR REPLACE FUNCTION public.touch_financial_expense_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS financial_expenses_touch
ON public.financial_expenses;

CREATE TRIGGER financial_expenses_touch
BEFORE UPDATE ON public.financial_expenses
FOR EACH ROW
EXECUTE FUNCTION public.touch_financial_expense_updated_at();

ALTER TABLE public.financial_expenses
ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.financial_expenses
TO authenticated;

GRANT ALL
ON public.financial_expenses
TO service_role;

DROP POLICY IF EXISTS "financial expenses arthur read"
ON public.financial_expenses;

CREATE POLICY "financial expenses arthur read"
ON public.financial_expenses
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "financial expenses arthur insert"
ON public.financial_expenses;

CREATE POLICY "financial expenses arthur insert"
ON public.financial_expenses
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "financial expenses arthur update"
ON public.financial_expenses;

CREATE POLICY "financial expenses arthur update"
ON public.financial_expenses
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "financial expenses arthur delete"
ON public.financial_expenses;

CREATE POLICY "financial expenses arthur delete"
ON public.financial_expenses
FOR DELETE
TO authenticated
USING (public.is_admin());

SELECT 'CUSTOS MENSAIS FINANCEIROS INSTALADOS COM SUCESSO' AS resultado;
