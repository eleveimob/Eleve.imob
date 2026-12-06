-- Função de gatilho do suporte não precisa ser chamável pela API (o gatilho continua funcionando).
REVOKE ALL ON FUNCTION public.support_fill_author() FROM PUBLIC, anon, authenticated;
