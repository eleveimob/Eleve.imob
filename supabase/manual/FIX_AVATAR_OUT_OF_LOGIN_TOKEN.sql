-- ELEVE - CORRIGE "400 Bad Request" nas funções (busca de imóveis, etc.)
-- Causa: a foto de perfil (texto base64) estava gravada também nos dados de login do usuário.
-- Esses dados vão dentro do token de login enviado em toda chamada às funções do servidor; acima de
-- ~16 KB o servidor recusa a chamada com "400 Bad Request" antes de executá-la.
-- Execute TODO este script no SQL Editor do Lovable Cloud. Idempotente.
-- Depois: cada usuário deve SAIR e ENTRAR de novo no sistema (para receber um token novo).

-- 1) Antes (opcional): tamanho dos dados de login de cada conta (acima de ~10000 já é perigoso)
-- SELECT email, length(raw_user_meta_data::text) AS tamanho FROM auth.users ORDER BY 2 DESC;

-- 2) Garante que a foto continua no perfil (onde o sistema a lê)
UPDATE public.profiles p
SET avatar_url = u.raw_user_meta_data ->> 'avatar_url'
FROM auth.users u
WHERE u.id = p.id
  AND p.avatar_url IS NULL
  AND (u.raw_user_meta_data ->> 'avatar_url') LIKE 'data:image/jpeg;base64,%'
  AND length(u.raw_user_meta_data ->> 'avatar_url') <= 500000;

-- 3) Remove a foto dos dados de login
UPDATE auth.users
SET raw_user_meta_data = raw_user_meta_data - 'avatar_url'
WHERE raw_user_meta_data ? 'avatar_url';

-- 4) Depois (opcional): deve mostrar tamanhos pequenos (poucas centenas)
-- SELECT email, length(raw_user_meta_data::text) AS tamanho FROM auth.users ORDER BY 2 DESC;
