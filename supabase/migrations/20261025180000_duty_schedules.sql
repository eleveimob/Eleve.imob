-- Escalas de plantão e indisponibilidade dos corretores.
CREATE TABLE IF NOT EXISTS public.broker_unavailability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('date', 'range', 'weekday')),
  date_from date,
  date_to date,
  weekday smallint CHECK (weekday IS NULL OR weekday BETWEEN 0 AND 6),
  shift text NOT NULL DEFAULT 'all' CHECK (shift IN ('all', 'morning', 'afternoon')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'weekday' AND weekday IS NOT NULL) OR (kind = 'date' AND date_from IS NOT NULL) OR (kind = 'range' AND date_from IS NOT NULL AND date_to IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS broker_unavailability_broker_idx ON public.broker_unavailability (broker_id);

CREATE TABLE IF NOT EXISTS public.duty_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  start_date date NOT NULL,
  days integer NOT NULL CHECK (days BETWEEN 1 AND 62),
  locations jsonb NOT NULL DEFAULT '[]'::jsonb,
  broker_ids uuid[] NOT NULL DEFAULT '{}',
  assignments jsonb NOT NULL DEFAULT '{}'::jsonb,
  colors jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS duty_schedules_start_idx ON public.duty_schedules (start_date DESC);

DROP TRIGGER IF EXISTS duty_schedules_touch ON public.duty_schedules;
CREATE TRIGGER duty_schedules_touch BEFORE UPDATE ON public.duty_schedules FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.broker_unavailability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duty_schedules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broker_unavailability, public.duty_schedules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.broker_unavailability, public.duty_schedules TO authenticated;
GRANT ALL ON public.broker_unavailability, public.duty_schedules TO service_role;

DROP POLICY IF EXISTS "unavailability team read" ON public.broker_unavailability;
CREATE POLICY "unavailability team read" ON public.broker_unavailability FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);
DROP POLICY IF EXISTS "unavailability manager write" ON public.broker_unavailability;
CREATE POLICY "unavailability manager write" ON public.broker_unavailability FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "duty schedules team read" ON public.duty_schedules;
CREATE POLICY "duty schedules team read" ON public.duty_schedules FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);
DROP POLICY IF EXISTS "duty schedules manager write" ON public.duty_schedules;
CREATE POLICY "duty schedules manager write" ON public.duty_schedules FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());
