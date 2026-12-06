-- ELEVE - AUTOMAÇÃO FINANCEIRA (comissão recebida / a receber)
-- Execute TODO este script no SQL Editor do Lovable Cloud. Idempotente.

-- AUTOMAÇÃO FINANCEIRA: controle de comissão recebida (a receber x recebida)
-- Pagamentos já efetuados aos corretores contam como comissão recebida; o campo só
-- precisa ser preenchido nas autorizações ainda não pagas.

ALTER TABLE public.financial_payments
  ADD COLUMN IF NOT EXISTS commission_received_at date;

CREATE INDEX IF NOT EXISTS financial_payments_to_receive_idx
  ON public.financial_payments (authorization_generated_at)
  WHERE commission_received_at IS NULL;
