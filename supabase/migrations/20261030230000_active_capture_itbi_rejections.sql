-- Captação Ativa: lembra que o portal da Prefeitura recusou o login ITBI de um corretor.
-- As credenciais ficam em itbi_portal_credentials (cofre cifrado da função itbi-credentials). Esta tabela guarda só
-- QUAL versão delas foi recusada (credential_updated_at): enquanto o corretor não salvar uma senha nova, o sistema não
-- tenta entrar de novo (evita bloquear a conta dele na Prefeitura). Ao salvar, updated_at muda e a trava some sozinha.
-- Sem acesso do navegador: só a Edge Function geosiap-extract, com a service role.
CREATE TABLE IF NOT EXISTS public.active_capture_itbi_rejections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_updated_at timestamptz NOT NULL,
  rejected_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.active_capture_itbi_rejections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.active_capture_itbi_rejections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.active_capture_itbi_rejections TO service_role;

COMMENT ON TABLE public.active_capture_itbi_rejections IS
  'Versão das credenciais ITBI recusada pelo portal. Acesso somente pela Edge Function geosiap-extract (service role); sem policies de propósito.';
