-- ELEVE: repair manager writes in Lovable Cloud and add company-wide monthly goals.
-- Safe to run more than once.

-- Canonical manager check. The authenticated JWT e-mail is the reliable source
-- for Arthur even when legacy user_roles/profile rows are incomplete.
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    lower(trim(coalesce(auth.jwt()->>'email', ''))) = 'arthur.barcellos@live.com'
    OR public.has_role(_user_id, 'admin')
    OR public.has_role(_user_id, 'manager')
$$;

-- Make sure Arthur's database role/profile are repaired as well.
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
    INSERT INTO public.profiles (id, full_name, email, approved, approved_at, approved_by)
    VALUES (arthur_id, 'Arthur Barcellos', 'arthur.barcellos@live.com', true, now(), arthur_id)
    ON CONFLICT (id) DO UPDATE
    SET email = 'arthur.barcellos@live.com',
        approved = true,
        approved_at = coalesce(public.profiles.approved_at, now()),
        approved_by = arthur_id;

    DELETE FROM public.user_roles WHERE user_id = arthur_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (arthur_id, 'admin'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
END $$;

-- Recreate management write policies so every admin operation uses the repaired
-- manager check above.
DROP POLICY IF EXISTS "goals manager write" ON public.monthly_goals;
CREATE POLICY "goals manager write" ON public.monthly_goals
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "captures manager write" ON public.property_captures;
CREATE POLICY "captures manager write" ON public.property_captures
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "opportunities manager write" ON public.opportunities;
CREATE POLICY "opportunities manager write" ON public.opportunities
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "attendance days manager write" ON public.attendance_days;
CREATE POLICY "attendance days manager write" ON public.attendance_days
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "attendance entries manager write" ON public.attendance_entries;
CREATE POLICY "attendance entries manager write" ON public.attendance_entries
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "attendance history manager write" ON public.attendance_status_history;
CREATE POLICY "attendance history manager write" ON public.attendance_status_history
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Company-wide goals are intentionally separate from broker goals.
CREATE TABLE IF NOT EXISTS public.company_monthly_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  year integer NOT NULL CHECK (year >= 2020),
  sales_target integer NOT NULL DEFAULT 0 CHECK (sales_target >= 0),
  vgv_target numeric(14,2) NOT NULL DEFAULT 0 CHECK (vgv_target >= 0),
  captures_target integer NOT NULL DEFAULT 0 CHECK (captures_target >= 0),
  capture_value_target numeric(14,2) NOT NULL DEFAULT 0 CHECK (capture_value_target >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(month, year)
);

ALTER TABLE public.company_monthly_goals ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_monthly_goals TO authenticated;
GRANT ALL ON public.company_monthly_goals TO service_role;

DROP POLICY IF EXISTS "company goals read" ON public.company_monthly_goals;
CREATE POLICY "company goals read" ON public.company_monthly_goals
FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "company goals manager write" ON public.company_monthly_goals;
CREATE POLICY "company goals manager write" ON public.company_monthly_goals
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.prevent_past_company_goal_changes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.year < extract(year from current_date)::int
     OR (NEW.year = extract(year from current_date)::int
         AND NEW.month < extract(month from current_date)::int) THEN
    RAISE EXCEPTION 'Metas de meses anteriores não podem ser alteradas.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS company_monthly_goals_prevent_past_changes ON public.company_monthly_goals;
CREATE TRIGGER company_monthly_goals_prevent_past_changes
BEFORE INSERT OR UPDATE ON public.company_monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.prevent_past_company_goal_changes();

DROP TRIGGER IF EXISTS company_monthly_goals_touch ON public.company_monthly_goals;
CREATE TRIGGER company_monthly_goals_touch
BEFORE UPDATE ON public.company_monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Recreate the draw function against the repaired manager check.
CREATE OR REPLACE FUNCTION public.draw_attendance_order(_day_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  WITH randomized AS (
    SELECT id, row_number() OVER (ORDER BY random())::int AS pos
    FROM public.attendance_entries
    WHERE day_id = _day_id AND status <> 'absent'
  )
  UPDATE public.attendance_entries e
     SET draw_order = r.pos,
         updated_at = now()
    FROM randomized r
   WHERE e.id = r.id;

  UPDATE public.attendance_entries
     SET draw_order = NULL,
         updated_at = now()
   WHERE day_id = _day_id
     AND status = 'absent';

  UPDATE public.attendance_days
     SET drawn_at = now()
   WHERE id = _day_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.draw_attendance_order(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.draw_attendance_order(uuid) TO authenticated'; END IF; END $g$;
