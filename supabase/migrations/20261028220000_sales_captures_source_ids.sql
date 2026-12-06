-- ID de origem nas vendas e captações importadas do sistema antigo, para a importação
-- poder ser rodada de novo sem duplicar. Só acrescenta colunas; nada é removido.
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_id text;
ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_id text;

CREATE UNIQUE INDEX IF NOT EXISTS sales_source_uidx
  ON public.sales (source_system, source_id) WHERE source_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS property_captures_source_uidx
  ON public.property_captures (source_system, source_id) WHERE source_id IS NOT NULL;
