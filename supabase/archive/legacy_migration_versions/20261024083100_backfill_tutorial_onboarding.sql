-- Existing accounts have already had access to the application. Do not re-open the automatic tutorial for them.
INSERT INTO public.user_onboarding (user_id, tutorial_seen_at)
SELECT id, now()
FROM public.profiles
ON CONFLICT (user_id) DO NOTHING;
