-- Fila de envio da assinatura eletrônica (convite, lembrete, cópia final) por WhatsApp e e-mail.
-- Só a infraestrutura: nada envia sozinho enquanto os provedores não forem configurados (docs/ASSINATURA_PROVEDORES.md).
-- A fila NÃO guarda código de acesso nem link (segredos): o código de uso único não é implementado nesta rodada.
-- Escrita só pela função esign-dispatch (chave de serviço); leitura só do Gestor. Idempotente.
CREATE TABLE IF NOT EXISTS public.esign_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  document_id uuid REFERENCES public.esign_documents(id) ON DELETE CASCADE,
  signer_id uuid REFERENCES public.esign_signers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('invite', 'reminder', 'completed')),
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  to_address text NOT NULL CHECK (char_length(to_address) BETWEEN 5 AND 200),
  template text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(params) <= 2000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'simulated', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  provider_message_id text,
  sent_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS esign_outbox_pending_idx ON public.esign_outbox (next_attempt_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS esign_outbox_document_idx ON public.esign_outbox (document_id);
CREATE INDEX IF NOT EXISTS esign_outbox_signer_idx ON public.esign_outbox (signer_id);
ALTER TABLE public.esign_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.esign_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.esign_outbox TO authenticated;
DROP POLICY IF EXISTS esign_outbox_gestor_read ON public.esign_outbox;
CREATE POLICY esign_outbox_gestor_read ON public.esign_outbox FOR SELECT TO authenticated USING (public.is_admin());
