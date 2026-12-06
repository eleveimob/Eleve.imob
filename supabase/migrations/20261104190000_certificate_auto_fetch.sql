-- Emissão automática de certidões por API (Infosimples): colunas de origem/resultado nos itens do dossiê e registro de custo.
-- Aditivo e idempotente. A chamada à API e a gravação do PDF acontecem só na Edge Function certificate-fetch (com a chave de serviço);
-- o token da Infosimples fica em secret da função (INFOSIMPLES_TOKEN) e nunca vai ao navegador.

ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS auto_outcome text;
ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS auto_summary text;
ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS auto_error text;
ALTER TABLE public.certificate_items ADD COLUMN IF NOT EXISTS auto_attempted_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'certificate_items_source_check') THEN
    ALTER TABLE public.certificate_items ADD CONSTRAINT certificate_items_source_check CHECK (source IN ('manual', 'api'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'certificate_items_auto_outcome_check') THEN
    ALTER TABLE public.certificate_items ADD CONSTRAINT certificate_items_auto_outcome_check CHECK (auto_outcome IS NULL OR auto_outcome IN ('negativa', 'com_apontamentos', 'consulta'));
  END IF;
END $$;

-- Um registro por chamada à API (sucesso ou erro): serve para o limite diário, a trava entre pedidos e a conferência de custo.
-- Não guarda dados do documento nem a resposta da API; só o resultado técnico.
CREATE TABLE IF NOT EXISTS public.certificate_fetch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid,
  dossier_id uuid,
  user_id uuid,
  cert_key text NOT NULL,
  service text NOT NULL,
  api_code integer,
  billable boolean NOT NULL DEFAULT false,
  price numeric(10, 4),
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS certificate_fetch_log_user_idx ON public.certificate_fetch_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS certificate_fetch_log_item_idx ON public.certificate_fetch_log (item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS certificate_fetch_log_day_idx ON public.certificate_fetch_log (created_at DESC);

ALTER TABLE public.certificate_fetch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_fetch_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.certificate_fetch_log TO service_role;
GRANT SELECT ON public.certificate_fetch_log TO authenticated;

-- Só o gestor lê o registro de custo.
DROP POLICY IF EXISTS certificate_fetch_log_admin_read ON public.certificate_fetch_log;
CREATE POLICY certificate_fetch_log_admin_read ON public.certificate_fetch_log FOR SELECT TO authenticated USING (public.is_admin());

NOTIFY pgrst, 'reload schema';
