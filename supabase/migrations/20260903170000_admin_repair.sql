-- Repair legacy ELEVE users and guarantee Arthur Barcellos as the canonical manager.
-- This migration is deliberately idempotent and may run whether or not the
-- management-suite profile columns have already been applied.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Backfill profiles for auth accounts that existed before the profile trigger.
INSERT INTO public.profiles (id, full_name, email)
SELECT
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(u.email, ''), '@', 1)),
  u.email
FROM auth.users u
ON CONFLICT (id) DO UPDATE
SET
  full_name = coalesce(public.profiles.full_name, EXCLUDED.full_name),
  email = coalesce(EXCLUDED.email, public.profiles.email);

-- Existing users without a role become viewers. Existing explicit roles are preserved.
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'viewer'::public.app_role
FROM auth.users u
WHERE lower(trim(coalesce(u.email, ''))) <> 'arthur.barcellos@live.com'
  AND NOT EXISTS (
    SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id
  )
ON CONFLICT (user_id, role) DO NOTHING;

-- Identify Arthur by the stable auth e-mail, not by a possibly missing profile name.
DO $$
DECLARE
  arthur_id uuid;
BEGIN
  SELECT u.id INTO arthur_id
  FROM auth.users u
  WHERE lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  ORDER BY u.created_at
  LIMIT 1;

  IF arthur_id IS NOT NULL THEN
    INSERT INTO public.profiles (id, full_name, email, approved, approved_at, approved_by)
    VALUES (
      arthur_id,
      'Arthur Barcellos',
      'arthur.barcellos@live.com',
      true,
      now(),
      arthur_id
    )
    ON CONFLICT (id) DO UPDATE
    SET
      full_name = CASE
        WHEN nullif(trim(public.profiles.full_name), '') IS NULL THEN 'Arthur Barcellos'
        ELSE public.profiles.full_name
      END,
      email = 'arthur.barcellos@live.com',
      approved = true,
      approved_at = coalesce(public.profiles.approved_at, now()),
      approved_by = arthur_id;

    DELETE FROM public.user_roles WHERE user_id = arthur_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (arthur_id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    RAISE WARNING 'Arthur manager account arthur.barcellos@live.com was not found in auth.users';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_role(_user_id, 'admin')
    OR public.has_role(_user_id, 'manager')
    OR EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = _user_id
        AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
    )
$$;

-- Keep new accounts pending by default, while Arthur's canonical account is
-- immediately restored as manager if it is ever recreated.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_arthur boolean := lower(trim(coalesce(NEW.email, ''))) = 'arthur.barcellos@live.com';
BEGIN
  INSERT INTO public.profiles (id, full_name, email, approved, approved_at, approved_by)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data->>'full_name', CASE WHEN is_arthur THEN 'Arthur Barcellos' ELSE NULL END),
    NEW.email,
    is_arthur,
    CASE WHEN is_arthur THEN now() ELSE NULL END,
    CASE WHEN is_arthur THEN NEW.id ELSE NULL END
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = coalesce(public.profiles.full_name, EXCLUDED.full_name),
    approved = CASE WHEN is_arthur THEN true ELSE public.profiles.approved END,
    approved_at = CASE WHEN is_arthur THEN coalesce(public.profiles.approved_at, now()) ELSE public.profiles.approved_at END,
    approved_by = CASE WHEN is_arthur THEN NEW.id ELSE public.profiles.approved_by END;

  IF is_arthur THEN
    DELETE FROM public.user_roles WHERE user_id = NEW.id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'viewer')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- Ensure the current profile policies support manager approval flows.
DROP POLICY IF EXISTS "own profile read" ON public.profiles;
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
DROP POLICY IF EXISTS "profiles read own or manager" ON public.profiles;
DROP POLICY IF EXISTS "profiles manager update" ON public.profiles;
DROP POLICY IF EXISTS "profiles own basic update" ON public.profiles;

CREATE POLICY "profiles read own or manager" ON public.profiles
FOR SELECT TO authenticated
USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "profiles manager update" ON public.profiles
FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "profiles own basic update" ON public.profiles
FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);
