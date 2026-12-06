-- Financeiro pessoal: base de datas (vencimento × caixa), cartões, recorrentes, orçamento por mês, importação, duplicidades e conciliação.
-- Tudo é do dono (RLS por dono). Estrutura apenas: nenhuma linha de dado é criada aqui. Aditivo e idempotente.
-- Decisão (docs/PROGRESSO_IMPORTACAO_FINANCEIRO_2026-11-18.md): os lançamentos existentes já eram valores realizados; ganham vencimento = data do lançamento e pagamento = data do lançamento.

ALTER TABLE public.personal_expenses
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS paid_date date,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'paid',
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS card_id uuid,
  ADD COLUMN IF NOT EXISTS installment_no integer,
  ADD COLUMN IF NOT EXISTS installment_total integer,
  ADD COLUMN IF NOT EXISTS recurring_id uuid,
  ADD COLUMN IF NOT EXISTS import_hash text,
  ADD COLUMN IF NOT EXISTS import_batch_id uuid;
ALTER TABLE public.personal_incomes
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS paid_date date,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'paid',
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS recurring_id uuid,
  ADD COLUMN IF NOT EXISTS import_hash text,
  ADD COLUMN IF NOT EXISTS import_batch_id uuid;

UPDATE public.personal_expenses SET due_date = expense_date, paid_date = expense_date WHERE due_date IS NULL;
UPDATE public.personal_incomes SET due_date = income_date, paid_date = income_date WHERE due_date IS NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_status_check') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_status_check CHECK (status IN ('pending', 'paid'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_incomes_status_check') THEN
    ALTER TABLE public.personal_incomes ADD CONSTRAINT personal_incomes_status_check CHECK (status IN ('pending', 'paid'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_installment_check') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_installment_check CHECK (installment_no IS NULL OR (installment_no >= 1 AND installment_total >= installment_no AND installment_total <= 360));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS personal_expenses_import_hash_uidx ON public.personal_expenses (created_by, import_hash) WHERE import_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS personal_incomes_import_hash_uidx ON public.personal_incomes (created_by, import_hash) WHERE import_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS personal_expenses_owner_due_idx ON public.personal_expenses (created_by, due_date);
CREATE INDEX IF NOT EXISTS personal_expenses_owner_paid_idx ON public.personal_expenses (created_by, paid_date);
CREATE INDEX IF NOT EXISTS personal_incomes_owner_due_idx ON public.personal_incomes (created_by, due_date);
CREATE INDEX IF NOT EXISTS personal_incomes_owner_paid_idx ON public.personal_incomes (created_by, paid_date);

CREATE TABLE IF NOT EXISTS public.finance_credit_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  closing_day integer NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
  due_day integer NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  card_limit numeric(14,2) CHECK (card_limit IS NULL OR card_limit >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.finance_recurring (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('expense', 'income')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 40),
  day_of_month integer NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  start_date date NOT NULL,
  end_date date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.finance_category_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 40),
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  limit_amount numeric(14,2) NOT NULL CHECK (limit_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, category, month)
);

CREATE TABLE IF NOT EXISTS public.finance_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  file_hash text NOT NULL,
  file_name text NOT NULL CHECK (char_length(file_name) <= 160),
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, file_hash)
);

CREATE TABLE IF NOT EXISTS public.finance_duplicate_dismissals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  pair_key text NOT NULL CHECK (char_length(pair_key) BETWEEN 3 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, pair_key)
);

CREATE TABLE IF NOT EXISTS public.finance_reconciliation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  statement_date date NOT NULL,
  description text NOT NULL CHECK (char_length(description) <= 200),
  amount numeric(14,2) NOT NULL,
  expense_id uuid REFERENCES public.personal_expenses(id) ON DELETE SET NULL,
  income_id uuid REFERENCES public.personal_incomes(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'matched', 'ignored')),
  import_batch_id uuid REFERENCES public.finance_import_batches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS finance_credit_cards_user_idx ON public.finance_credit_cards (user_id);
CREATE INDEX IF NOT EXISTS finance_recurring_user_idx ON public.finance_recurring (user_id, active);
CREATE INDEX IF NOT EXISTS finance_category_budgets_user_month_idx ON public.finance_category_budgets (user_id, month);
CREATE INDEX IF NOT EXISTS finance_reconciliation_user_date_idx ON public.finance_reconciliation_items (user_id, statement_date);
CREATE INDEX IF NOT EXISTS finance_reconciliation_expense_idx ON public.finance_reconciliation_items (expense_id);
CREATE INDEX IF NOT EXISTS finance_reconciliation_income_idx ON public.finance_reconciliation_items (income_id);
CREATE INDEX IF NOT EXISTS finance_reconciliation_batch_idx ON public.finance_reconciliation_items (import_batch_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_credit_cards', 'finance_recurring', 'finance_category_budgets', 'finance_import_batches', 'finance_duplicate_dismissals', 'finance_reconciliation_items']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_own', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))', t || '_own', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_card_fk') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_card_fk FOREIGN KEY (card_id) REFERENCES public.finance_credit_cards(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_recurring_fk') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_recurring_fk FOREIGN KEY (recurring_id) REFERENCES public.finance_recurring(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_incomes_recurring_fk') THEN
    ALTER TABLE public.personal_incomes ADD CONSTRAINT personal_incomes_recurring_fk FOREIGN KEY (recurring_id) REFERENCES public.finance_recurring(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_expenses_batch_fk') THEN
    ALTER TABLE public.personal_expenses ADD CONSTRAINT personal_expenses_batch_fk FOREIGN KEY (import_batch_id) REFERENCES public.finance_import_batches(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_incomes_batch_fk') THEN
    ALTER TABLE public.personal_incomes ADD CONSTRAINT personal_incomes_batch_fk FOREIGN KEY (import_batch_id) REFERENCES public.finance_import_batches(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS personal_expenses_card_idx ON public.personal_expenses (card_id);
CREATE INDEX IF NOT EXISTS personal_expenses_recurring_idx ON public.personal_expenses (recurring_id);
CREATE INDEX IF NOT EXISTS personal_incomes_recurring_idx ON public.personal_incomes (recurring_id);
CREATE INDEX IF NOT EXISTS personal_expenses_batch_idx ON public.personal_expenses (import_batch_id);
CREATE INDEX IF NOT EXISTS personal_incomes_batch_idx ON public.personal_incomes (import_batch_id);
