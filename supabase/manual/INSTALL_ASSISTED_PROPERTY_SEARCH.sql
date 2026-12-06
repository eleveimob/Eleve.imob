-- ================================================================
-- ELEVE | BUSCA ASSISTIDA MULTIPORTAIS
-- Cole TODO este conteúdo no SQL Editor do Supabase e execute uma vez.
-- ================================================================

begin;

create table if not exists public.assisted_property_searches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'partial', 'failed')),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  requested_sources jsonb not null default '[]'::jsonb check (jsonb_typeof(requested_sources) = 'array'),
  result_count integer not null default 0 check (result_count >= 0),
  duplicate_count integer not null default 0 check (duplicate_count >= 0),
  source_count integer not null default 0 check (source_count >= 0),
  completed_sources integer not null default 0 check (completed_sources >= 0),
  failed_sources integer not null default 0 check (failed_sources >= 0),
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.assisted_property_search_source_runs (
  id uuid primary key default gen_random_uuid(),
  search_id uuid not null references public.assisted_property_searches(id) on delete cascade,
  source_id text not null,
  source_name text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'empty', 'failed', 'unsupported')),
  result_count integer not null default 0 check (result_count >= 0),
  message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (search_id, source_id)
);

create table if not exists public.assisted_property_search_results (
  id uuid primary key default gen_random_uuid(),
  search_id uuid not null references public.assisted_property_searches(id) on delete cascade,
  source_id text not null,
  source_name text not null,
  source_domain text not null,
  external_url text not null,
  title text not null,
  property_type text,
  transaction text check (transaction is null or transaction in ('venda', 'aluguel')),
  city text,
  neighborhood text,
  price numeric(14, 2) check (price is null or price >= 0),
  bedrooms integer check (bedrooms is null or bedrooms >= 0),
  bathrooms integer check (bathrooms is null or bathrooms >= 0),
  parking_spaces integer check (parking_spaces is null or parking_spaces >= 0),
  area_m2 numeric(10, 2) check (area_m2 is null or area_m2 >= 0),
  cover_image_url text,
  match_score integer not null default 0 check (match_score between 0 and 100),
  captured_at timestamptz not null default now(),
  unique (search_id, external_url)
);

create index if not exists assisted_property_searches_created_by_created_at_idx
  on public.assisted_property_searches (created_by, created_at desc);
create index if not exists assisted_property_searches_status_idx
  on public.assisted_property_searches (status, created_at desc);
create index if not exists assisted_property_search_source_runs_search_id_idx
  on public.assisted_property_search_source_runs (search_id, status);
create index if not exists assisted_property_search_results_search_id_score_idx
  on public.assisted_property_search_results (search_id, match_score desc, captured_at desc);

alter table public.assisted_property_searches enable row level security;
alter table public.assisted_property_search_source_runs enable row level security;
alter table public.assisted_property_search_results enable row level security;

drop policy if exists "assistant searches: owner or manager reads" on public.assisted_property_searches;
drop policy if exists "assistant searches: owner creates" on public.assisted_property_searches;
drop policy if exists "assistant searches: owner or manager updates" on public.assisted_property_searches;
drop policy if exists "assistant searches: owner or manager deletes" on public.assisted_property_searches;
create policy "assistant searches: owner or manager reads"
  on public.assisted_property_searches for select to authenticated
  using (created_by = auth.uid() or public.is_admin());
create policy "assistant searches: owner creates"
  on public.assisted_property_searches for insert to authenticated
  with check (created_by = auth.uid() or public.is_admin());
create policy "assistant searches: owner or manager updates"
  on public.assisted_property_searches for update to authenticated
  using (created_by = auth.uid() or public.is_admin())
  with check (created_by = auth.uid() or public.is_admin());
create policy "assistant searches: owner or manager deletes"
  on public.assisted_property_searches for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

drop policy if exists "assistant source runs: owner or manager reads" on public.assisted_property_search_source_runs;
create policy "assistant source runs: owner or manager reads"
  on public.assisted_property_search_source_runs for select to authenticated
  using (
    exists (
      select 1 from public.assisted_property_searches searches
      where searches.id = search_id and (searches.created_by = auth.uid() or public.is_admin())
    )
  );

drop policy if exists "assistant results: owner or manager reads" on public.assisted_property_search_results;
create policy "assistant results: owner or manager reads"
  on public.assisted_property_search_results for select to authenticated
  using (
    exists (
      select 1 from public.assisted_property_searches searches
      where searches.id = search_id and (searches.created_by = auth.uid() or public.is_admin())
    )
  );

grant select, insert, update, delete on public.assisted_property_searches to authenticated;
grant select on public.assisted_property_search_source_runs to authenticated;
grant select on public.assisted_property_search_results to authenticated;

commit;
