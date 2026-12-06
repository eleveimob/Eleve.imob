-- Fontes de lead oferecidas no sistema: Chaves na Mão, Imovelweb, Canal Pro, Plantão, Carteira, C2S e Facebook.
-- Os valores antigos continuam válidos para não quebrar leads já cadastrados.
alter table public.leads drop constraint if exists leads_source_check;
alter table public.leads add constraint leads_source_check check (
  source in ('chaves_na_mao', 'imovel_web', 'canal_pro', 'plantao', 'carteira', 'c2s', 'facebook', 'whatsapp', 'instagram', 'indicacao', 'site', 'manual', 'outro')
);
