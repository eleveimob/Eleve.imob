-- Locações: captação própria (captador sobe de 10% para 15%) e contrato anexado (lido pelo Smart Scan).
-- Corretor 40%, captador 10%/15% e gerente 5% do valor da mensalidade, uma única vez (cálculo em src/lib/rentalRules.ts).
-- Idempotente.
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS captor_self boolean;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS contract_path text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS contract_name text;
NOTIFY pgrst, 'reload schema';
