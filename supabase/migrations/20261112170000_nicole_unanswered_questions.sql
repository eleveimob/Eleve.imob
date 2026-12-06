-- Lista interna das dúvidas que a Nicole não soube responder (e ofereceu transferir): só tema e pergunta SEM dados pessoais.
-- O bot grava com a chave de serviço (a pergunta já vem sem números, e-mails e links); só o Gestor lê. Serve para alimentar a base de conhecimento.
CREATE TABLE IF NOT EXISTS public.nicole_unanswered_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  tema text NOT NULL CHECK (char_length(tema) BETWEEN 2 AND 40),
  pergunta text NOT NULL CHECK (char_length(pergunta) BETWEEN 4 AND 200),
  motivo text NOT NULL CHECK (motivo IN ('duvida', 'conversa_longa', 'sem_ia', 'ia_falhou', 'negociacao'))
);
CREATE INDEX IF NOT EXISTS nicole_unanswered_questions_created_idx ON public.nicole_unanswered_questions (created_at DESC);
ALTER TABLE public.nicole_unanswered_questions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nicole_unanswered_questions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nicole_unanswered_questions TO authenticated;
DROP POLICY IF EXISTS nicole_unanswered_gestor_read ON public.nicole_unanswered_questions;
CREATE POLICY nicole_unanswered_gestor_read ON public.nicole_unanswered_questions FOR SELECT TO authenticated USING (public.is_admin());
