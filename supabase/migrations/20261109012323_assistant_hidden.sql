-- Ocultar o Bolsonaro: preferência da PRÓPRIA conta (vale em qualquer aparelho). Oculto = sem botão, balões, falas nem áudios. Idempotente.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assistant_hidden boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.set_my_assistant_hidden(_hidden boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.'; END IF;
  UPDATE public.profiles SET assistant_hidden = coalesce(_hidden, false) WHERE id = (SELECT auth.uid());
  RETURN coalesce(_hidden, false);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_assistant_hidden(boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.set_my_assistant_hidden(boolean) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_my_assistant_hidden(boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.set_my_assistant_hidden(boolean) TO authenticated'; END IF; END $g$;

NOTIFY pgrst, 'reload schema';
