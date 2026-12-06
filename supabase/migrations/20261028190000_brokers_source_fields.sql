-- Campos para importar corretores de outro sistema sem duplicar: o ID de origem liga o
-- corretor aos imóveis e captações do backup antigo. Só acrescenta colunas; nada é removido.
ALTER TABLE public.brokers
  ADD COLUMN IF NOT EXISTS creci text,
  ADD COLUMN IF NOT EXISTS role_title text,
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_id text,
  ADD COLUMN IF NOT EXISTS source_avatar_file text,
  ADD COLUMN IF NOT EXISTS source_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_updated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS brokers_source_uidx
  ON public.brokers (source_system, source_id)
  WHERE source_id IS NOT NULL;
