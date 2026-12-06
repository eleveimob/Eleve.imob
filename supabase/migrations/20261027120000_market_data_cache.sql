-- Mercado Atual: último valor válido de cada fonte do Banco Central (SGS e taxas por instituição).
-- Só a função market-data (service role) lê e grava; o navegador recebe os dados pela função.
create table if not exists public.market_data_cache (
  key text primary key check (char_length(key) <= 80),
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.market_data_cache enable row level security;
revoke all on public.market_data_cache from anon, authenticated;
