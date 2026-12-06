-- ELEVE management suite: permissions, goals, attendance, opportunities and captures

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- New accounts are brokers/viewers awaiting Arthur's approval instead of automatic admins.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, approved)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name', NEW.email, false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'viewer')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Promote the already registered Arthur Barcellos account to the manager/admin role.
DO $$
DECLARE arthur_id uuid;
BEGIN
  SELECT id INTO arthur_id
  FROM public.profiles
  WHERE lower(trim(coalesce(full_name,''))) = 'arthur santos'
  ORDER BY created_at
  LIMIT 1;

  IF arthur_id IS NOT NULL THEN
    DELETE FROM public.user_roles WHERE user_id = arthur_id;
    INSERT INTO public.user_roles(user_id, role) VALUES (arthur_id, 'admin')
      ON CONFLICT (user_id, role) DO NOTHING;
    UPDATE public.profiles
      SET approved = true, approved_at = coalesce(approved_at, now()), approved_by = arthur_id
      WHERE id = arthur_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user_id, 'admin') OR public.has_role(_user_id, 'manager')
$$;

DROP POLICY IF EXISTS "own profile read" ON public.profiles;
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "profiles read own or manager" ON public.profiles FOR SELECT TO authenticated
USING (auth.uid() = id OR public.is_admin());
CREATE POLICY "profiles manager update" ON public.profiles FOR UPDATE TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "profiles own basic update" ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Restrict detailed sales to managers or the broker linked to the signed-in account.
DROP POLICY IF EXISTS "sales read" ON public.sales;
CREATE POLICY "sales manager or own broker read" ON public.sales FOR SELECT TO authenticated
USING (
  public.is_admin()
  OR broker_id = (SELECT p.broker_id FROM public.profiles p WHERE p.id = auth.uid() AND p.approved)
);

CREATE TABLE IF NOT EXISTS public.monthly_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  year integer NOT NULL CHECK (year >= 2020),
  sales_target integer NOT NULL DEFAULT 0 CHECK (sales_target >= 0),
  vgv_target numeric(14,2) NOT NULL DEFAULT 0 CHECK (vgv_target >= 0),
  captures_target integer NOT NULL DEFAULT 0 CHECK (captures_target >= 0),
  capture_value_target numeric(14,2) NOT NULL DEFAULT 0 CHECK (capture_value_target >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(broker_id, month, year)
);

CREATE TABLE IF NOT EXISTS public.property_captures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  property_code text NOT NULL,
  property_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (property_value >= 0),
  captured_at date NOT NULL DEFAULT current_date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS property_captures_broker_date_idx ON public.property_captures(broker_id, captured_at);

CREATE TABLE IF NOT EXISTS public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  property_code text,
  property_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (property_value >= 0),
  prize_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (prize_value >= 0),
  description text,
  active boolean NOT NULL DEFAULT true,
  expires_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE public.attendance_status AS ENUM ('present','visit','service','absent');

CREATE TABLE IF NOT EXISTS public.attendance_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_date date NOT NULL UNIQUE DEFAULT current_date,
  drawn_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id uuid NOT NULL REFERENCES public.attendance_days(id) ON DELETE CASCADE,
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  draw_order integer,
  status public.attendance_status NOT NULL DEFAULT 'present',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(day_id, broker_id)
);

CREATE TABLE IF NOT EXISTS public.attendance_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.attendance_entries(id) ON DELETE CASCADE,
  status public.attendance_status NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS attendance_history_entry_idx ON public.attendance_status_history(entry_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.log_attendance_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.attendance_status_history(entry_id, status, changed_by)
    VALUES (NEW.id, NEW.status, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS attendance_status_log ON public.attendance_entries;
CREATE TRIGGER attendance_status_log
AFTER INSERT OR UPDATE OF status ON public.attendance_entries
FOR EACH ROW EXECUTE FUNCTION public.log_attendance_status();

CREATE OR REPLACE FUNCTION public.draw_attendance_order(_day_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not authorized'; END IF;
  WITH randomized AS (
    SELECT id, row_number() OVER (ORDER BY random())::int AS pos
    FROM public.attendance_entries
    WHERE day_id = _day_id AND status <> 'absent'
  )
  UPDATE public.attendance_entries e SET draw_order = r.pos, updated_at = now()
  FROM randomized r WHERE e.id = r.id;

  UPDATE public.attendance_entries SET draw_order = NULL, updated_at = now()
  WHERE day_id = _day_id AND status = 'absent';
  UPDATE public.attendance_days SET drawn_at = now() WHERE id = _day_id;
END;
$$;

-- Public ranking RPC exposes aggregates only, not other brokers' sale details.
CREATE OR REPLACE FUNCTION public.ranking_summary(_year integer, _month integer DEFAULT NULL)
RETURNS TABLE(broker_id uuid, signed_count bigint, signed_vgv numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id,
         count(s.id) FILTER (WHERE s.status = 'signed') AS signed_count,
         coalesce(sum(s.sale_value) FILTER (WHERE s.status = 'signed'), 0) AS signed_vgv
  FROM public.brokers b
  LEFT JOIN public.sales s ON s.broker_id = b.id
    AND extract(year from s.sale_date)::int = _year
    AND (_month IS NULL OR extract(month from s.sale_date)::int = _month)
  WHERE b.active
  GROUP BY b.id;
$$;
DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ranking_summary(integer, integer) TO authenticated'; END IF; END $g$;

-- RLS for all management tables.
ALTER TABLE public.monthly_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_status_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.monthly_goals, public.property_captures, public.opportunities, public.attendance_days, public.attendance_entries, public.attendance_status_history TO authenticated;
GRANT ALL ON public.monthly_goals, public.property_captures, public.opportunities, public.attendance_days, public.attendance_entries, public.attendance_status_history TO service_role;

CREATE POLICY "goals read approved" ON public.monthly_goals FOR SELECT TO authenticated USING (true);
CREATE POLICY "goals manager write" ON public.monthly_goals FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "captures read approved" ON public.property_captures FOR SELECT TO authenticated USING (true);
CREATE POLICY "captures manager write" ON public.property_captures FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "opportunities read" ON public.opportunities FOR SELECT TO authenticated USING (active OR public.is_admin());
CREATE POLICY "opportunities manager write" ON public.opportunities FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "attendance read" ON public.attendance_days FOR SELECT TO authenticated USING (true);
CREATE POLICY "attendance days manager write" ON public.attendance_days FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "attendance entries read" ON public.attendance_entries FOR SELECT TO authenticated USING (true);
CREATE POLICY "attendance entries manager write" ON public.attendance_entries FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "attendance history read" ON public.attendance_status_history FOR SELECT TO authenticated USING (true);
CREATE POLICY "attendance history manager write" ON public.attendance_status_history FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE TRIGGER monthly_goals_touch BEFORE UPDATE ON public.monthly_goals FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER property_captures_touch BEFORE UPDATE ON public.property_captures FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER opportunities_touch BEFORE UPDATE ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
