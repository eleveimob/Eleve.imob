-- RG da pessoa do dossiê de certidões (dado de apoio da ficha; aditivo e idempotente).
ALTER TABLE public.certificate_parties ADD COLUMN IF NOT EXISTS rg text;
NOTIFY pgrst, 'reload schema';
