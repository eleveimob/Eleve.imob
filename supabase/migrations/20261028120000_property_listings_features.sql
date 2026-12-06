-- Diferenciais do imóvel (planilha de anúncios: "Benefícios do imóvel"), mostrados no cartão do bot de WhatsApp.
alter table public.property_listings add column if not exists features text[] not null default '{}';
