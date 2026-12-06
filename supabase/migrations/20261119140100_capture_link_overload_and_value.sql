-- Complementa 20261119140000: (1) remove a sobrecarga de 2 argumentos de create_capture_authorization_link (chamada sem tipos ficava ambígua
-- com a nova de 4 argumentos; o cliente usa argumentos nomeados e a nova aceita as chamadas antigas pelos DEFAULT);
-- (2) a submissão de locação grava property_value = 0, permitido só quando há aluguel.
DROP FUNCTION IF EXISTS public.create_capture_authorization_link(text, uuid);
ALTER TABLE public.capture_authorization_submissions DROP CONSTRAINT IF EXISTS capture_authorization_submissions_property_value_check;
ALTER TABLE public.capture_authorization_submissions ADD CONSTRAINT capture_authorization_submissions_property_value_check
  CHECK (property_value > 0 OR (property_value = 0 AND rent_value IS NOT NULL));
