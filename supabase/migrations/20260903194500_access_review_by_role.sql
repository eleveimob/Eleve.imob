-- ELEVE: approval flow by function instead of manual broker linking.

-- Compatibility prerequisites for Lovable Cloud databases that may not have received
-- every previous management migration.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS access_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS assigned_role text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    lower(trim(coalesce(auth.jwt()->>'email', ''))) = 'arthur.barcellos@live.com'
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = _user_id
        AND ur.role::text IN ('admin', 'manager')
    );
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_access_status_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_access_status_check
      CHECK (access_status IN ('pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_assigned_role_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_assigned_role_check
      CHECK (assigned_role IS NULL OR assigned_role IN ('broker', 'manager'));
  END IF;
END $$;

-- Preserve already-approved accounts while giving old unapproved accounts the new pending state.
UPDATE public.profiles
SET access_status = 'approved'
WHERE approved = true
  AND access_status <> 'approved';

UPDATE public.profiles p
SET assigned_role = CASE
  WHEN EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = p.id AND ur.role::text IN ('admin', 'manager')
  ) THEN 'manager'
  ELSE 'broker'
END
WHERE p.approved = true
  AND p.assigned_role IS NULL;

-- New signups always start pending. The manager decides the function later.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    approved,
    access_status,
    assigned_role
  )
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.email,
    false,
    'pending',
    NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = COALESCE(public.profiles.full_name, EXCLUDED.full_name),
    email = COALESCE(public.profiles.email, EXCLUDED.email);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'viewer'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Arthur remains the canonical manager account.
DO $$
DECLARE
  arthur_id uuid;
BEGIN
  SELECT id INTO arthur_id
  FROM auth.users
  WHERE lower(trim(coalesce(email, ''))) = 'arthur.barcellos@live.com'
  ORDER BY created_at
  LIMIT 1;

  IF arthur_id IS NOT NULL THEN
    UPDATE public.profiles
    SET approved = true,
        access_status = 'approved',
        assigned_role = 'manager',
        approved_at = COALESCE(approved_at, now()),
        approved_by = COALESCE(approved_by, arthur_id),
        reviewed_at = COALESCE(reviewed_at, now()),
        reviewed_by = COALESCE(reviewed_by, arthur_id)
    WHERE id = arthur_id;

    DELETE FROM public.user_roles WHERE user_id = arthur_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (arthur_id, 'admin'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
END $$;

-- One manager action now performs the entire access review.
-- For brokers, the technical broker association is automatic and invisible to the manager UI.
CREATE OR REPLACE FUNCTION public.review_user_access(
  _target_user_id uuid,
  _assigned_role text,
  _decision text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_name text;
  target_email text;
  resolved_broker_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas um gestor pode revisar acessos.';
  END IF;

  IF _target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'O gestor não pode revisar o próprio acesso.';
  END IF;

  IF _decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decisão de acesso inválida.';
  END IF;

  SELECT full_name, email
  INTO target_name, target_email
  FROM public.profiles
  WHERE id = _target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.';
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal do gestor não pode ser alterada por este fluxo.';
  END IF;

  IF _decision = 'reject' THEN
    DELETE FROM public.user_roles WHERE user_id = _target_user_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, 'viewer'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.profiles
    SET approved = false,
        access_status = 'rejected',
        assigned_role = NULL,
        broker_id = NULL,
        reviewed_at = now(),
        reviewed_by = auth.uid()
    WHERE id = _target_user_id;

    RETURN;
  END IF;

  IF _assigned_role NOT IN ('broker', 'manager') THEN
    RAISE EXCEPTION 'Escolha uma função válida antes de autorizar.';
  END IF;

  IF _assigned_role = 'broker' THEN
    -- First try e-mail, then exact normalized name. If none exists, create the broker automatically.
    IF NULLIF(trim(coalesce(target_email, '')), '') IS NOT NULL THEN
      SELECT id INTO resolved_broker_id
      FROM public.brokers
      WHERE lower(trim(coalesce(email, ''))) = lower(trim(target_email))
      ORDER BY active DESC, created_at
      LIMIT 1;
    END IF;

    IF resolved_broker_id IS NULL AND NULLIF(trim(coalesce(target_name, '')), '') IS NOT NULL THEN
      SELECT id INTO resolved_broker_id
      FROM public.brokers
      WHERE lower(trim(name)) = lower(trim(target_name))
      ORDER BY active DESC, created_at
      LIMIT 1;
    END IF;

    IF resolved_broker_id IS NULL THEN
      INSERT INTO public.brokers (name, email, active)
      VALUES (
        COALESCE(NULLIF(trim(target_name), ''), split_part(COALESCE(target_email, 'Corretor'), '@', 1)),
        NULLIF(trim(coalesce(target_email, '')), ''),
        true
      )
      RETURNING id INTO resolved_broker_id;
    ELSE
      UPDATE public.brokers
      SET email = COALESCE(email, NULLIF(trim(coalesce(target_email, '')), '')),
          active = true,
          updated_at = now()
      WHERE id = resolved_broker_id;
    END IF;
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _target_user_id;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    _target_user_id,
    CASE
      WHEN _assigned_role = 'manager' THEN 'manager'::public.app_role
      ELSE 'viewer'::public.app_role
    END
  );

  UPDATE public.profiles
  SET approved = true,
      access_status = 'approved',
      assigned_role = _assigned_role,
      broker_id = CASE WHEN _assigned_role = 'broker' THEN resolved_broker_id ELSE NULL END,
      approved_at = now(),
      approved_by = auth.uid(),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _target_user_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.review_user_access(uuid, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.review_user_access(uuid, text, text) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.review_user_access(uuid, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.review_user_access(uuid, text, text) TO service_role'; END IF; END $g$;
