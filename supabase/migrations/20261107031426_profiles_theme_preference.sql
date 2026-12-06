-- Preferência de aparência por usuário (claro, escuro ou automático). Aditiva e idempotente.
-- Leitura: política própria já existente em profiles. Escrita: só pela função abaixo (cada pessoa altera só a sua).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme_preference text NOT NULL DEFAULT 'system';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_theme_preference_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_theme_preference_check CHECK (theme_preference IN ('light', 'dark', 'system'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.set_my_theme_preference(_theme text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.'; END IF;
  IF _theme IS NULL OR _theme NOT IN ('light', 'dark', 'system') THEN RAISE EXCEPTION 'Aparência inválida.'; END IF;
  UPDATE public.profiles SET theme_preference = _theme WHERE id = (SELECT auth.uid());
  RETURN _theme;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_theme_preference(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_my_theme_preference(text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_theme_preference(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.set_my_theme_preference(text) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
