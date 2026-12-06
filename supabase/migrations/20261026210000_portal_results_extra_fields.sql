-- Busca em portais: guarda também suítes, condomínio, IPTU e código de referência quando o anúncio os mostra.
alter table public.assisted_property_search_results
  add column if not exists suites integer,
  add column if not exists condo_fee numeric(12, 2),
  add column if not exists iptu numeric(12, 2),
  add column if not exists reference_code text;
