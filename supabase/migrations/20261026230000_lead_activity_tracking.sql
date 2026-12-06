-- Registro de atividades com data e tipo, "última atividade" do lead (base do aviso de 3 dias sem atividade)
-- e fim da etapa "Perdido": leads perdidos passam a ficar em Arquivados com o motivo.

alter table public.lead_activities add column if not exists occurred_at timestamptz not null default now();
alter table public.lead_activities drop constraint if exists lead_activities_kind_check;
alter table public.lead_activities add constraint lead_activities_kind_check check (
  kind in ('created', 'stage', 'note', 'assigned', 'contact', 'analysis', 'edit', 'archive', 'restore', 'call', 'whatsapp', 'email', 'visit', 'meeting', 'proposal_sent')
);
create index if not exists lead_activities_lead_occurred_idx on public.lead_activities (lead_id, occurred_at desc);

alter table public.leads add column if not exists last_activity_at timestamptz not null default now();
update public.leads set last_activity_at = greatest(created_at, updated_at);
create index if not exists leads_last_activity_idx on public.leads (last_activity_at) where archived_at is null;

create or replace function public.lead_activity_touch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.leads
     set last_activity_at = greatest(last_activity_at, least(new.occurred_at, now()))
   where id = new.lead_id;
  return new;
end;
$$;
DO $g$ BEGIN IF to_regprocedure('public.lead_activity_touch()') IS NOT NULL THEN EXECUTE 'revoke all on function public.lead_activity_touch() from public, anon, authenticated'; END IF; END $g$;
drop trigger if exists lead_activity_touch_trg on public.lead_activities;
create trigger lead_activity_touch_trg after insert on public.lead_activities for each row execute function public.lead_activity_touch();

-- A coluna "Perdido" saiu do quadro: o que estava perdido vai para Arquivados, com o motivo.
update public.leads
   set archived_at = coalesce(archived_at, now()),
       archived_reason = coalesce(archived_reason, 'Perdido')
 where stage = 'lost';
