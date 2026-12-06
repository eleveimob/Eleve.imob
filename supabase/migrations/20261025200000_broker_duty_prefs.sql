-- Preferências de plantão por corretor: turno preferido, limite por semana e de dias seguidos.
CREATE TABLE IF NOT EXISTS public.broker_duty_prefs (
  broker_id uuid PRIMARY KEY REFERENCES public.brokers(id) ON DELETE CASCADE,
  preferred_shift text NOT NULL DEFAULT 'any' CHECK (preferred_shift IN ('any', 'morning', 'afternoon')),
  max_per_week smallint CHECK (max_per_week IS NULL OR max_per_week BETWEEN 0 AND 14),
  max_consecutive_days smallint CHECK (max_consecutive_days IS NULL OR max_consecutive_days BETWEEN 1 AND 7),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS broker_duty_prefs_touch ON public.broker_duty_prefs;
CREATE TRIGGER broker_duty_prefs_touch BEFORE UPDATE ON public.broker_duty_prefs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
ALTER TABLE public.broker_duty_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broker_duty_prefs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.broker_duty_prefs TO authenticated;
GRANT ALL ON public.broker_duty_prefs TO service_role;
DROP POLICY IF EXISTS "duty prefs team read" ON public.broker_duty_prefs;
CREATE POLICY "duty prefs team read" ON public.broker_duty_prefs FOR SELECT TO authenticated USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);
DROP POLICY IF EXISTS "duty prefs manager write" ON public.broker_duty_prefs;
CREATE POLICY "duty prefs manager write" ON public.broker_duty_prefs FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
