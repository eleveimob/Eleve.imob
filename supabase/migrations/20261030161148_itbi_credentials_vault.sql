-- Credenciais pessoais do portal ITBI: nunca ficam disponíveis pela Data API.
-- O valor é cifrado pela Edge Function antes de chegar a esta tabela.
CREATE TABLE IF NOT EXISTS public.itbi_portal_credentials (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  cpf_encrypted text NOT NULL,
  password_encrypted text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.itbi_portal_credentials ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.itbi_portal_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.itbi_portal_credentials TO service_role;

DROP TRIGGER IF EXISTS itbi_portal_credentials_touch ON public.itbi_portal_credentials;
CREATE TRIGGER itbi_portal_credentials_touch
BEFORE UPDATE ON public.itbi_portal_credentials
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
