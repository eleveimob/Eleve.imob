-- Recuperar uma certidão já paga cujo PDF não foi guardado: o link do comprovante (válido por 7 dias na API) e o resultado lido ficam
-- no registro de custo, que só o gestor lê. Também guarda o motivo técnico das falhas (sem conteúdo do documento).
ALTER TABLE public.certificate_fetch_log ADD COLUMN IF NOT EXISTS receipt_url text;
ALTER TABLE public.certificate_fetch_log ADD COLUMN IF NOT EXISTS parsed jsonb;
ALTER TABLE public.certificate_fetch_log ADD COLUMN IF NOT EXISTS detail text;
NOTIFY pgrst, 'reload schema';
