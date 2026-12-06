-- Ex-corretores: quem saiu da equipe some do cadastro, da roleta, das seleções e do login, mas o nome continua
-- nas vendas, captações e locações em que participou. O registro fica em brokers (mesmo id de antes, para os
-- vínculos e as comissões continuarem válidos), inativo, sem e-mail e marcado com archived_at.
ALTER TABLE public.brokers ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- (Os registros de ex-corretores do sistema de origem não fazem parte da base da ELEVE.)
