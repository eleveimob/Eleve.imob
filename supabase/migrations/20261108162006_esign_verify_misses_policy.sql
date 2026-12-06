-- Tabela interna do limite de consultas: só as funções do banco acessam. A política explícita nega qualquer acesso direto pela API.
DROP POLICY IF EXISTS "esign_verify_misses_no_direct_access" ON public.esign_verify_misses;
CREATE POLICY "esign_verify_misses_no_direct_access" ON public.esign_verify_misses FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);
REVOKE ALL ON public.esign_verify_misses FROM anon, authenticated;
