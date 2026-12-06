-- Base de imóveis da cidade (inscrições fornecidas pela prefeitura no CSV): só endereço, sem dados pessoais.
-- Serve para buscar o imóvel ao cadastrar uma captação e para mostrar o endereço de um imóvel não captado.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.city_property_registry (
  inscricao text PRIMARY KEY,
  tipo_logradouro text,
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS city_property_registry_bairro_idx ON public.city_property_registry (bairro);
CREATE INDEX IF NOT EXISTS city_property_registry_logradouro_trgm_idx ON public.city_property_registry USING gin (logradouro extensions.gin_trgm_ops);

ALTER TABLE public.city_property_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.city_property_registry FROM PUBLIC, anon;
GRANT SELECT ON public.city_property_registry TO authenticated;
GRANT ALL ON public.city_property_registry TO service_role;

-- Qualquer corretor aprovado pode consultar a base de endereços da cidade.
DROP POLICY IF EXISTS city_property_registry_read ON public.city_property_registry;
CREATE POLICY city_property_registry_read ON public.city_property_registry FOR SELECT TO authenticated
  USING (public.has_page_access('captures', false));
