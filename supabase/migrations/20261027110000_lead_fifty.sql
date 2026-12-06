-- Lead Fifty: o lead é dividido com até 3 corretores parceiros além do responsável.
-- Os parceiros enxergam e atendem o lead (leitura e atualização) como se fosse deles.
alter table public.leads add column if not exists is_fifty boolean not null default false;
alter table public.leads add column if not exists fifty_broker_ids uuid[] not null default '{}';
alter table public.leads drop constraint if exists leads_fifty_max_three;
alter table public.leads add constraint leads_fifty_max_three check (cardinality(fifty_broker_ids) <= 3);

-- Mantém os dados coerentes: sem Fifty não há parceiros; sem repetidos, sem vazios e sem o próprio responsável.
create or replace function public.leads_normalize_fifty()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_fifty is not true then
    new.fifty_broker_ids := '{}';
  else
    new.fifty_broker_ids := coalesce(array(
      select distinct partner from unnest(coalesce(new.fifty_broker_ids, '{}')) as partner
      where partner is not null and partner is distinct from new.owner_broker_id
    ), '{}');
    if cardinality(new.fifty_broker_ids) > 3 then
      raise exception 'Um lead Fifty pode ter no máximo 3 corretores parceiros.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists leads_normalize_fifty_trg on public.leads;
create trigger leads_normalize_fifty_trg before insert or update on public.leads for each row execute function public.leads_normalize_fifty();

create index if not exists leads_fifty_brokers_idx on public.leads using gin (fifty_broker_ids) where is_fifty;

-- Parceiros Fifty passam a ver e atualizar o lead.
drop policy if exists "leads read" on public.leads;
create policy "leads read" on public.leads for select to authenticated using (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null or public.eleve_approved_broker_id() = any (fifty_broker_ids)))
);

drop policy if exists "leads update" on public.leads;
create policy "leads update" on public.leads for update to authenticated
using (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null or public.eleve_approved_broker_id() = any (fifty_broker_ids)))
)
with check (
  public.is_admin(auth.uid())
  or (public.eleve_approved_broker_id() is not null and (owner_broker_id = public.eleve_approved_broker_id() or owner_broker_id is null or public.eleve_approved_broker_id() = any (fifty_broker_ids)))
);
