-- Controle de Leads (kanban): leads, histórico de atividades e integrações com Canal Pro (Grupo OLX) e Chaves na Mão.
-- Regras de acesso: gestor vê e edita tudo; corretor aprovado vê os leads dele e os ainda sem dono (fila), e só pode pegar para si ou mexer nos próprios.

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source text not null default 'manual' check (source in ('canal_pro', 'chaves_na_mao', 'whatsapp', 'instagram', 'indicacao', 'site', 'manual', 'outro')),
  external_id text,
  name text not null default 'Sem nome' check (char_length(name) <= 160),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  message text check (message is null or char_length(message) <= 4000),
  property_code text check (property_code is null or char_length(property_code) <= 80),
  property_title text check (property_title is null or char_length(property_title) <= 300),
  property_url text check (property_url is null or char_length(property_url) <= 600),
  property_price numeric(14, 2),
  transaction text check (transaction is null or transaction in ('venda', 'aluguel')),
  lead_type text check (lead_type is null or char_length(lead_type) <= 60),
  temperature text check (temperature is null or temperature in ('baixa', 'media', 'alta')),
  stage text not null default 'new' check (stage in ('new', 'contacted', 'visit', 'proposal', 'won', 'lost')),
  owner_broker_id uuid references public.brokers(id) on delete set null,
  first_contact_at timestamptz,
  next_action_at timestamptz,
  notes text check (notes is null or char_length(notes) <= 6000),
  tags text[] not null default '{}',
  archived_at timestamptz,
  archived_reason text check (archived_reason is null or char_length(archived_reason) <= 300),
  whatsapp_analysis jsonb,
  raw jsonb,
  created_by uuid references auth.users(id) on delete set null default auth.uid()
);

create unique index if not exists leads_source_external_id_key on public.leads (source, external_id) where external_id is not null;
create index if not exists leads_stage_idx on public.leads (stage) where archived_at is null;
create index if not exists leads_owner_idx on public.leads (owner_broker_id);
create index if not exists leads_created_idx on public.leads (created_at desc);

create table if not exists public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('created', 'stage', 'note', 'assigned', 'contact', 'analysis', 'edit', 'archive', 'restore')),
  body text check (body is null or char_length(body) <= 2000),
  actor uuid references auth.users(id) on delete set null default auth.uid()
);
create index if not exists lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);

create table if not exists public.lead_integrations (
  source text primary key check (source in ('canal_pro', 'chaves_na_mao')),
  secret_hash text,
  account_email text,
  enabled boolean not null default false,
  last_received_at timestamptz,
  received_count integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now()
);
insert into public.lead_integrations (source) values ('canal_pro'), ('chaves_na_mao') on conflict do nothing;

create or replace function public.leads_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists leads_touch_trg on public.leads;
create trigger leads_touch_trg before update on public.leads for each row execute function public.leads_touch();

alter table public.leads enable row level security;
alter table public.lead_activities enable row level security;
alter table public.lead_integrations enable row level security;

revoke all on public.leads, public.lead_activities, public.lead_integrations from anon;
grant select, insert, update, delete on public.leads to authenticated;
grant select, insert on public.lead_activities to authenticated;
grant select on public.lead_integrations to authenticated;

-- Corretor aprovado enxerga os próprios leads e os sem dono; gestor enxerga todos.
drop policy if exists "leads read" on public.leads;
create policy "leads read" on public.leads for select to authenticated using (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null))
);

drop policy if exists "leads insert" on public.leads;
create policy "leads insert" on public.leads for insert to authenticated with check (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id is null or owner_broker_id = public.eleve_approved_broker_id()))
);

drop policy if exists "leads update" on public.leads;
create policy "leads update" on public.leads for update to authenticated
using (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null))
)
with check (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null))
);

drop policy if exists "leads delete" on public.leads;
create policy "leads delete" on public.leads for delete to authenticated using (public.is_admin(auth.uid()));

drop policy if exists "lead activities read" on public.lead_activities;
create policy "lead activities read" on public.lead_activities for select to authenticated using (exists (select 1 from public.leads l where l.id = lead_id));
drop policy if exists "lead activities insert" on public.lead_activities;
create policy "lead activities insert" on public.lead_activities for insert to authenticated with check (exists (select 1 from public.leads l where l.id = lead_id) and actor = auth.uid());

drop policy if exists "lead integrations read" on public.lead_integrations;
create policy "lead integrations read" on public.lead_integrations for select to authenticated using (public.is_admin(auth.uid()));

-- O segredo nunca fica legível: guardamos só o hash SHA-256 e a função de configuração é restrita ao gestor.
create or replace function public.set_lead_integration(_source text, _secret text, _account_email text, _enabled boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'Apenas o gestor configura integrações.'; end if;
  if _source not in ('canal_pro', 'chaves_na_mao') then raise exception 'Integração desconhecida.'; end if;
  update public.lead_integrations set
    secret_hash = case when coalesce(btrim(_secret), '') <> '' then encode(extensions.digest(convert_to(btrim(_secret), 'utf8'), 'sha256'), 'hex') else secret_hash end,
    account_email = case when _source = 'chaves_na_mao' then lower(nullif(btrim(coalesce(_account_email, '')), '')) else account_email end,
    enabled = _enabled and (secret_hash is not null or coalesce(btrim(_secret), '') <> ''),
    last_error = null,
    updated_at = now()
  where source = _source;
end;
$$;
DO $g$ BEGIN IF to_regprocedure('public.set_lead_integration(text, text, text, boolean)') IS NOT NULL THEN EXECUTE 'revoke all on function public.set_lead_integration(text, text, text, boolean) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_lead_integration(text, text, text, boolean)') IS NOT NULL THEN EXECUTE 'grant execute on function public.set_lead_integration(text, text, text, boolean) to authenticated'; END IF; END $g$;

-- A tabela de integrações não expõe o hash do segredo para o navegador.
revoke select on public.lead_integrations from authenticated;
grant select (source, account_email, enabled, last_received_at, received_count, last_error, updated_at) on public.lead_integrations to authenticated;

-- Tempo real: o navegador é avisado quando um lead entra (respeitando as regras de acesso acima).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leads') then
    alter publication supabase_realtime add table public.leads;
  end if;
end $$;
