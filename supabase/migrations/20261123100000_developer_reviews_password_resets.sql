-- Conta de desenvolvedor (ex.: Bruno) também recebe e autoriza os pedidos de nova senha, estando com o modo desenvolvedor ligado ou desligado.
-- (A autorização em si passa pela função de borda "signup", que também foi liberada para essas contas.)
DROP POLICY IF EXISTS "desenvolvedor lê pedidos de nova senha" ON public.password_reset_codes;
CREATE POLICY "desenvolvedor lê pedidos de nova senha" ON public.password_reset_codes FOR SELECT TO authenticated USING (public.is_developer_account());

CREATE OR REPLACE FUNCTION public.dismiss_password_reset(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public.is_admin() OR public.is_developer_account()) THEN RAISE EXCEPTION 'Somente o gestor ou o desenvolvedor pode dispensar pedidos.'; END IF;
  UPDATE public.password_reset_codes SET used_at = now() WHERE id = _id AND used_at IS NULL;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.dismiss_password_reset(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.dismiss_password_reset(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.dismiss_password_reset(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.dismiss_password_reset(uuid) TO authenticated'; END IF; END $g$;
