-- ELEVE - SMART SCAN DE CONTRATO (dados da venda para o financeiro)
-- Execute TODO este script no SQL Editor do Lovable Cloud / Supabase.
-- Idempotente: seguro para executar novamente.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS seller_name text,
  ADD COLUMN IF NOT EXISTS buyer_name text,
  ADD COLUMN IF NOT EXISTS property_address text,
  ADD COLUMN IF NOT EXISTS commission_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS commission_pct numeric(7,4);

ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_commission_amount_nonnegative,
  ADD CONSTRAINT sales_commission_amount_nonnegative CHECK (commission_amount IS NULL OR commission_amount >= 0),
  DROP CONSTRAINT IF EXISTS sales_commission_pct_range,
  ADD CONSTRAINT sales_commission_pct_range CHECK (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 100));
