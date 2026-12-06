-- Certidões em duas etapas (TJSP): o pedido devolve um número e a certidão é baixada depois por esse número.
-- Aditivo e idempotente.
ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS auto_ref text;
ALTER TABLE public.certificate_items DROP CONSTRAINT IF EXISTS certificate_items_auto_outcome_check;
ALTER TABLE public.certificate_items ADD CONSTRAINT certificate_items_auto_outcome_check
  CHECK (auto_outcome IS NULL OR auto_outcome IN ('negativa', 'com_apontamentos', 'consulta', 'pedido'));
NOTIFY pgrst, 'reload schema';
