-- Colunas e índices definidos nas migrations do repositório que não existiam no banco importado.
-- Somente aditivo: nenhum dado é alterado ou removido.

-- Assinatura privada do corretor (20260912260000_broker_authorization_signatures)
ALTER TABLE public.brokers
  ADD COLUMN IF NOT EXISTS authorization_signature_path text,
  ADD COLUMN IF NOT EXISTS authorization_signature_updated_at timestamptz;

-- Anexo da autorização e co-corretores na captação (20260912230000, 20260913100000)
ALTER TABLE public.property_captures
  ADD COLUMN IF NOT EXISTS authorization_file_path text,
  ADD COLUMN IF NOT EXISTS authorization_file_name text,
  ADD COLUMN IF NOT EXISTS authorization_file_mime_type text,
  ADD COLUMN IF NOT EXISTS authorization_file_size bigint,
  ADD COLUMN IF NOT EXISTS co_broker_ids uuid[];

-- Comissão recebida (20261018130000_financial_automation)
ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS commission_received_at date;

CREATE INDEX IF NOT EXISTS financial_payments_to_receive_idx
  ON public.financial_payments (authorization_generated_at)
  WHERE commission_received_at IS NULL;

-- Logo opcional dos links úteis (20261019140000_proposals_fifty_and_account_delete)
ALTER TABLE public.useful_links
  ADD COLUMN IF NOT EXISTS logo_url text CHECK (logo_url IS NULL OR (char_length(logo_url) <= 600 AND logo_url ~* '^https?://'));

-- Índice do cadastro de proprietários (20260912190000_capture_owner_registry_and_conflicts)
CREATE INDEX IF NOT EXISTS capture_authorization_links_owner_idx
  ON public.capture_authorization_links(owner_id, submitted_at DESC)
  WHERE owner_id IS NOT NULL;
