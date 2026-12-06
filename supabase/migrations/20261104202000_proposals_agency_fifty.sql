-- Proposta em "Fifty imobiliário": o negócio é dividido com outra imobiliária e a comissão total da imobiliária cai de 6% para 3%.
-- Aditivo e idempotente; a regra do percentual fica no código (src/lib/agencyCommission.ts).
ALTER TABLE public.purchase_proposals ADD COLUMN IF NOT EXISTS is_agency_fifty boolean NOT NULL DEFAULT false;
NOTIFY pgrst, 'reload schema';
