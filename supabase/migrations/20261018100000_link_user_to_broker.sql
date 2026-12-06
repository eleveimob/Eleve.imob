-- Vínculo manual entre a conta que fez login e um corretor já cadastrado.
-- Somente o gestor executa; uma conta por corretor; a conta principal não é alterada.

CREATE OR REPLACE FUNCTION public.link_user_to_broker(_user_id uuid, _broker_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_email text;
  conflict_user uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode vincular contas a corretores.';
  END IF;

  SELECT p.email INTO target_email FROM public.profiles p WHERE p.id = _user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.';
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal não pode ser vinculada a um corretor.';
  END IF;

  -- Desvincular: a conta continua existindo, mas deixa de enxergar dados de qualquer corretor.
  IF _broker_id IS NULL THEN
    UPDATE public.profiles SET broker_id = NULL WHERE id = _user_id;
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _broker_id) THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  SELECT p.id INTO conflict_user
  FROM public.profiles p
  WHERE p.broker_id = _broker_id AND p.id <> _user_id
  LIMIT 1;
  IF conflict_user IS NOT NULL THEN
    RAISE EXCEPTION 'Este corretor já está vinculado a outra conta. Desvincule a outra conta primeiro.';
  END IF;

  UPDATE public.profiles
  SET broker_id = _broker_id,
      approved = true,
      access_status = 'approved',
      assigned_role = 'broker',
      approved_at = coalesce(approved_at, now()),
      approved_by = coalesce(approved_by, auth.uid()),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _user_id;

  DELETE FROM public.user_roles WHERE user_id = _user_id;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (_user_id, 'viewer'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  UPDATE public.brokers
  SET email = coalesce(email, NULLIF(trim(coalesce(target_email, '')), '')),
      active = true,
      updated_at = now()
  WHERE id = _broker_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.link_user_to_broker(uuid, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.link_user_to_broker(uuid, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.link_user_to_broker(uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.link_user_to_broker(uuid, uuid) TO authenticated, service_role'; END IF; END $g$;
