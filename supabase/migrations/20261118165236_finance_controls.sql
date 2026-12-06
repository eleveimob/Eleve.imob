-- Controles do financeiro pessoal do corretor e do gerente: orçamento por categoria, metas, provisão de impostos e comprovantes.
-- Tudo é do dono (user_id = auth.uid()); ninguém lê o de outra pessoa, nem o gerente nem o gestor. Aditivo e idempotente.

CREATE TABLE IF NOT EXISTS public.finance_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 40),
  monthly_limit numeric(14,2) NOT NULL CHECK (monthly_limit > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, category)
);

CREATE TABLE IF NOT EXISTS public.finance_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('monthly_income', 'savings', 'reserve', 'commission')),
  target numeric(14,2) NOT NULL CHECK (target > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind)
);

CREATE TABLE IF NOT EXISTS public.finance_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  tax_reserve_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_reserve_pct >= 0 AND tax_reserve_pct <= 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.finance_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finance_budgets_own ON public.finance_budgets;
CREATE POLICY finance_budgets_own ON public.finance_budgets FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS finance_goals_own ON public.finance_goals;
CREATE POLICY finance_goals_own ON public.finance_goals FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS finance_settings_own ON public.finance_settings;
CREATE POLICY finance_settings_own ON public.finance_settings FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.finance_budgets, public.finance_goals, public.finance_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_budgets, public.finance_goals, public.finance_settings TO authenticated;

-- Comprovante da despesa pessoal: o arquivo fica no bucket privado, na pasta do próprio usuário.
ALTER TABLE public.personal_expenses ADD COLUMN IF NOT EXISTS receipt_path text;
ALTER TABLE public.personal_expenses ADD COLUMN IF NOT EXISTS receipt_name text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('finance-receipts', 'finance-receipts', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS finance_receipts_read_own ON storage.objects;
CREATE POLICY finance_receipts_read_own ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'finance-receipts' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS finance_receipts_insert_own ON storage.objects;
CREATE POLICY finance_receipts_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'finance-receipts' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS finance_receipts_delete_own ON storage.objects;
CREATE POLICY finance_receipts_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'finance-receipts' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
