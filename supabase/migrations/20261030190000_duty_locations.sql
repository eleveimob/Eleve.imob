-- Locais de plantão criados pelo gestor (nome, cor, dias e horários de funcionamento), além dos locais padrão do código.
-- Idempotente.
CREATE TABLE IF NOT EXISTS public.duty_locations (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9_-]{2,60}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 40),
  bg text NOT NULL CHECK (bg ~ '^#[0-9A-Fa-f]{6}$'),
  fg text NOT NULL CHECK (fg ~ '^#[0-9A-Fa-f]{6}$'),
  morning text NOT NULL DEFAULT '09:00' CHECK (morning ~ '^\d{2}:\d{2}$'),
  afternoon text NOT NULL DEFAULT '13:30' CHECK (afternoon ~ '^\d{2}:\d{2}$'),
  close_time text CHECK (close_time IS NULL OR close_time ~ '^\d{2}:\d{2}$'),
  weekdays smallint[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  sort integer NOT NULL DEFAULT 100,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.duty_locations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS duty_locations_read ON public.duty_locations;
CREATE POLICY duty_locations_read ON public.duty_locations FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'));
DROP POLICY IF EXISTS duty_locations_admin ON public.duty_locations;
CREATE POLICY duty_locations_admin ON public.duty_locations FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.duty_locations TO authenticated;
NOTIFY pgrst, 'reload schema';
