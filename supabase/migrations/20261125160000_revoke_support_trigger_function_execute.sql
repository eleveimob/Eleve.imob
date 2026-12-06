-- Função de gatilho do suporte não precisa ser chamável pela API (o gatilho continua funcionando).
DO $g$ BEGIN IF to_regprocedure('public.support_fill_author()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.support_fill_author() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
