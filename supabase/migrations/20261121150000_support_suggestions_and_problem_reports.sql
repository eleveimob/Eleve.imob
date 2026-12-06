-- Suporte: sugestões e relatos de problema. Qualquer conta aprovada registra; só os DESENVOLVEDORES (contas em developer_access) leem tudo e mudam o andamento.
-- O próprio autor vê o que enviou. O gestor (admin) NÃO lê o que os outros enviam.

CREATE OR REPLACE FUNCTION public.is_developer_account(_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(EXISTS (
    SELECT 1 FROM public.developer_access d JOIN public.profiles p ON p.id = d.user_id
    WHERE d.user_id = _user_id AND _user_id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
  ), false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.is_developer_account(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.is_developer_account(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.is_developer_account(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_developer_account(uuid) TO authenticated'; END IF; END $g$;

CREATE TABLE IF NOT EXISTS public.support_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 5 AND 4000),
  status text NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'lido', 'em_andamento', 'concluido', 'descartado')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_problem_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text,
  page text NOT NULL CHECK (char_length(btrim(page)) BETWEEN 2 AND 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 5 AND 4000),
  screenshot_path text CHECK (screenshot_path IS NULL OR char_length(screenshot_path) <= 300),
  user_agent text CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
  status text NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'lido', 'em_andamento', 'concluido', 'descartado')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_suggestions_user_idx ON public.support_suggestions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_problem_reports_user_idx ON public.support_problem_reports (user_id, created_at DESC);

-- Nome de quem enviou (fixo no envio) e carimbo de atualização.
CREATE OR REPLACE FUNCTION public.support_fill_author()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.user_id := (SELECT auth.uid());
    NEW.status := 'novo';
    NEW.author_name := coalesce((SELECT nullif(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = NEW.user_id), (SELECT p.email FROM public.profiles p WHERE p.id = NEW.user_id));
  ELSE
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS support_suggestions_fill ON public.support_suggestions;
CREATE TRIGGER support_suggestions_fill BEFORE INSERT OR UPDATE ON public.support_suggestions FOR EACH ROW EXECUTE FUNCTION public.support_fill_author();
DROP TRIGGER IF EXISTS support_problem_reports_fill ON public.support_problem_reports;
CREATE TRIGGER support_problem_reports_fill BEFORE INSERT OR UPDATE ON public.support_problem_reports FOR EACH ROW EXECUTE FUNCTION public.support_fill_author();

ALTER TABLE public.support_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_problem_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_suggestions, public.support_problem_reports FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.support_suggestions, public.support_problem_reports TO authenticated;
GRANT UPDATE (status) ON public.support_suggestions, public.support_problem_reports TO authenticated;

DROP POLICY IF EXISTS support_suggestions_insert_own ON public.support_suggestions;
CREATE POLICY support_suggestions_insert_own ON public.support_suggestions FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'));
DROP POLICY IF EXISTS support_suggestions_read ON public.support_suggestions;
CREATE POLICY support_suggestions_read ON public.support_suggestions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_developer_account());
DROP POLICY IF EXISTS support_suggestions_dev_update ON public.support_suggestions;
CREATE POLICY support_suggestions_dev_update ON public.support_suggestions FOR UPDATE TO authenticated
  USING (public.is_developer_account()) WITH CHECK (public.is_developer_account());

DROP POLICY IF EXISTS support_reports_insert_own ON public.support_problem_reports;
CREATE POLICY support_reports_insert_own ON public.support_problem_reports FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved')
              AND (screenshot_path IS NULL OR split_part(screenshot_path, '/', 1) = (SELECT auth.uid())::text));
DROP POLICY IF EXISTS support_reports_read ON public.support_problem_reports;
CREATE POLICY support_reports_read ON public.support_problem_reports FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_developer_account());
DROP POLICY IF EXISTS support_reports_dev_update ON public.support_problem_reports;
CREATE POLICY support_reports_dev_update ON public.support_problem_reports FOR UPDATE TO authenticated
  USING (public.is_developer_account()) WITH CHECK (public.is_developer_account());

-- Prints: bucket privado (5 MB, só imagem). Cada conta grava na própria pasta; lê o autor e os desenvolvedores.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('support-screenshots', 'support-screenshots', false, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880, allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'];

DROP POLICY IF EXISTS support_screenshots_insert ON storage.objects;
CREATE POLICY support_screenshots_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'support-screenshots' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS support_screenshots_read ON storage.objects;
CREATE POLICY support_screenshots_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'support-screenshots' AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR public.is_developer_account()));
