-- Fila de leitura da Busca Assistida: páginas do sitemap ainda por ler em cada fonte. Só a função de borda (service_role) acessa.
CREATE TABLE IF NOT EXISTS public.assisted_property_search_work (
  search_id uuid NOT NULL REFERENCES public.assisted_property_searches(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  pending jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(pending) = 'array'),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (search_id, source_id)
);
ALTER TABLE public.assisted_property_search_work ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assisted_property_search_work FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.assisted_property_search_work TO service_role;
