-- Persistent onboarding state: the automatic tutorial is shown only once per account.
CREATE TABLE IF NOT EXISTS public.user_onboarding (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tutorial_seen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_onboarding ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "onboarding own read" ON public.user_onboarding;
DROP POLICY IF EXISTS "onboarding own insert" ON public.user_onboarding;
DROP POLICY IF EXISTS "onboarding own update" ON public.user_onboarding;
DROP POLICY IF EXISTS "onboarding manager read" ON public.user_onboarding;

CREATE POLICY "onboarding own read" ON public.user_onboarding
FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "onboarding own insert" ON public.user_onboarding
FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "onboarding own update" ON public.user_onboarding
FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

CREATE POLICY "onboarding manager read" ON public.user_onboarding
FOR SELECT TO authenticated
USING (public.is_admin());
