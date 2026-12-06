-- Ciclo de melhoria supervisionado da Nicole (nicole_feedback) e relatório agregado de estilo (nicole_style_report). Nada entra no treinamento sem aprovação do gestor e anonimização.
CREATE TABLE IF NOT EXISTS public.nicole_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.whatsapp_messages(id) ON DELETE SET NULL,
  rating text NOT NULL CHECK (rating IN ('boa', 'ruim')),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  correction text CHECK (correction IS NULL OR (char_length(correction) <= 1000 AND correction !~ '\d{8,}' AND correction !~ '@')),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'rejeitado', 'incorporado')),
  example_anonymized jsonb,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 500)
);
CREATE INDEX IF NOT EXISTS nicole_feedback_status_idx ON public.nicole_feedback (status, created_at DESC);
CREATE INDEX IF NOT EXISTS nicole_feedback_message_idx ON public.nicole_feedback (message_id);
ALTER TABLE public.nicole_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nicole_feedback_insert_own ON public.nicole_feedback;
CREATE POLICY nicole_feedback_insert_own ON public.nicole_feedback FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND public.eleve_role() IS NOT NULL
    AND status = 'pendente' AND reviewed_by IS NULL AND reviewed_at IS NULL AND example_anonymized IS NULL);
DROP POLICY IF EXISTS nicole_feedback_select_own_or_gestor ON public.nicole_feedback;
CREATE POLICY nicole_feedback_select_own_or_gestor ON public.nicole_feedback FOR SELECT TO authenticated
  USING (created_by = (SELECT auth.uid()) OR public.eleve_is_gestor());
DROP POLICY IF EXISTS nicole_feedback_review_gestor ON public.nicole_feedback;
CREATE POLICY nicole_feedback_review_gestor ON public.nicole_feedback FOR UPDATE TO authenticated
  USING (public.eleve_is_gestor()) WITH CHECK (public.eleve_is_gestor());
DROP POLICY IF EXISTS nicole_feedback_delete_gestor ON public.nicole_feedback;
CREATE POLICY nicole_feedback_delete_gestor ON public.nicole_feedback FOR DELETE TO authenticated
  USING (public.eleve_is_gestor());
REVOKE ALL ON public.nicole_feedback FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nicole_feedback TO authenticated;

CREATE OR REPLACE FUNCTION public.nicole_style_report(p_days integer DEFAULT 30)
RETURNS TABLE (day date, bot_messages integer, avg_chars numeric, multi_question_pct numeric, cliche_pct numeric, list_pct numeric, long_pct numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.eleve_is_gestor() THEN
    RAISE EXCEPTION 'apenas gestor' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         count(*)::integer,
         round(avg(char_length(m.body))::numeric, 1),
         round(100.0 * count(*) FILTER (WHERE char_length(m.body) - char_length(replace(m.body, '?', '')) > 1) / count(*), 1),
         round(100.0 * count(*) FILTER (WHERE lower(m.body) ~ '(entendo|compreendo) (perfeitamente )?(a |sua |suas )?(sua )?d[uú]vida|(fico|estou|ficamos|estamos) (sempre )?[aà] (sua )?disposi[cç][aã]o|conforme solicitad|agrade[cç]emos o contato|caso (voc[eê] )?tenha (mais )?(alguma )?d[uú]vida|n[aã]o hesite|vale ressaltar|prezad') / count(*), 1),
         round(100.0 * count(*) FILTER (WHERE m.body ~ '(^|\n)\s*([-•*]|\d+[.)])\s+\S') / count(*), 1),
         round(100.0 * count(*) FILTER (WHERE char_length(m.body) > 700) / count(*), 1)
  FROM public.whatsapp_messages m
  WHERE m.direction = 'out' AND m.author = 'bot'
    AND m.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  GROUP BY 1
  ORDER BY 1;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_style_report(integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_style_report(integer) FROM anon, PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_style_report(integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_style_report(integer) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
