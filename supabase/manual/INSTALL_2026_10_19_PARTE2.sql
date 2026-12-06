-- =====================================================================
-- ELEVE · SQL desta rodada (parte 2) — pode rodar mais de uma vez sem problema
--  1) Propostas em Fifty (corretor parceiro)
--  2) Excluir conta de acesso (somente o gestor)
--  3) Links úteis: logo personalizado
-- Requer a parte 1 (INSTALL_2026_10_19_COMPLETO.sql) já executada.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- =========================================================
-- 1. Propostas em Fifty (dividida com outro corretor)
-- =========================================================
ALTER TABLE public.purchase_proposals
  ADD COLUMN IF NOT EXISTS is_fifty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fifty_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;

ALTER TABLE public.purchase_proposals DROP CONSTRAINT IF EXISTS purchase_proposals_fifty_check;
ALTER TABLE public.purchase_proposals
  ADD CONSTRAINT purchase_proposals_fifty_check
  CHECK ((NOT is_fifty AND fifty_broker_id IS NULL) OR (is_fifty AND fifty_broker_id IS NOT NULL AND fifty_broker_id <> broker_id));

CREATE INDEX IF NOT EXISTS purchase_proposals_fifty_idx ON public.purchase_proposals (fifty_broker_id) WHERE fifty_broker_id IS NOT NULL;

-- O corretor parceiro do Fifty também vê e atualiza a proposta.
DROP POLICY IF EXISTS "proposals read own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals read own or manager" ON public.purchase_proposals
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id());

DROP POLICY IF EXISTS "proposals update own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals update own or manager" ON public.purchase_proposals
FOR UPDATE TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id())
WITH CHECK (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id());

-- =========================================================
-- 2. Excluir conta de acesso (somente o gestor)
-- Remove o login e o perfil. O cadastro do corretor, vendas, captações e
-- demais registros continuam; os campos "criado por" ficam em branco.
-- =========================================================
CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  target_email text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode excluir contas.';
  END IF;
  IF _user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode excluir a sua própria conta.';
  END IF;

  SELECT coalesce(p.email, u.email) INTO target_email
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = _user_id;
  IF NOT FOUND THEN
    -- Perfil sem login (resto de uma exclusão antiga): remove só o perfil.
    DELETE FROM public.profiles WHERE id = _user_id;
    RETURN;
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal da ELEVE não pode ser excluída.';
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _user_id;
  DELETE FROM public.profiles WHERE id = _user_id;
  DELETE FROM auth.users WHERE id = _user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated, service_role;

-- =========================================================
-- 3. Links úteis: logo personalizado (opcional)
-- =========================================================
ALTER TABLE public.useful_links
  ADD COLUMN IF NOT EXISTS logo_url text CHECK (logo_url IS NULL OR (char_length(logo_url) <= 600 AND logo_url ~* '^https?://'));
