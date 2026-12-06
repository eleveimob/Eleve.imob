-- ELEVE: configurações de conta do próprio usuário.
-- Permite que gestor e corretores atualizem apenas a própria foto de perfil.
-- Para corretores vinculados, a foto também é sincronizada com brokers.photo_url.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url text;

-- Aproveita fotos já existentes dos corretores vinculados.
UPDATE public.profiles p
SET avatar_url = b.photo_url
FROM public.brokers b
WHERE p.broker_id = b.id
  AND p.avatar_url IS NULL
  AND b.photo_url IS NOT NULL;

CREATE OR REPLACE FUNCTION public.update_my_account_avatar(
  _avatar_url text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  resolved_avatar text;
  linked_broker_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão não encontrada.';
  END IF;

  resolved_avatar := NULLIF(trim(coalesce(_avatar_url, '')), '');

  IF resolved_avatar IS NOT NULL THEN
    -- O frontend reduz a imagem antes do envio; este limite evita payloads abusivos.
    IF length(resolved_avatar) > 500000 THEN
      RAISE EXCEPTION 'A imagem de perfil é muito grande.';
    END IF;

    IF resolved_avatar NOT LIKE 'data:image/jpeg;base64,%'
       AND resolved_avatar NOT LIKE 'data:image/jpg;base64,%'
       AND resolved_avatar NOT LIKE 'data:image/png;base64,%'
       AND resolved_avatar NOT LIKE 'data:image/webp;base64,%' THEN
      RAISE EXCEPTION 'Formato de imagem de perfil inválido.';
    END IF;
  END IF;

  UPDATE public.profiles
  SET avatar_url = resolved_avatar
  WHERE id = auth.uid()
  RETURNING broker_id INTO linked_broker_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil da conta não encontrado.';
  END IF;

  -- Usuário secundário só consegue alterar a foto da ficha de corretor
  -- que está vinculada à própria conta. Nenhum broker_id é recebido do cliente.
  IF linked_broker_id IS NOT NULL THEN
    UPDATE public.brokers
    SET photo_url = resolved_avatar,
        updated_at = now()
    WHERE id = linked_broker_id;
  END IF;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.update_my_account_avatar(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_my_account_avatar(text) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_my_account_avatar(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_my_account_avatar(text) TO authenticated, service_role'; END IF; END $g$;

SELECT 'CONFIGURACOES DE PERFIL INSTALADAS COM SUCESSO' AS resultado;
