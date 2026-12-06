create table if not exists public.festa_champions_campaigns (
 id uuid primary key default gen_random_uuid(),
 title text not null default 'Festa dos Campeões',
 starts_on date not null,
 ends_on date not null,
 active boolean not null default true,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint valid_festa_period check(ends_on>=starts_on)
);
create unique index if not exists festa_campaign_one_active_idx on public.festa_champions_campaigns(active) where active=true;
create table if not exists public.festa_champions_alerts (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.festa_champions_campaigns(id),
 broker_id uuid not null references public.brokers(id),
 recipient_user_id uuid not null references auth.users(id),
 kind text not null check(kind in ('incentive','qualified')),
 evidence jsonb not null,
 delivered_at timestamptz not null default now(),
 unique(campaign_id,broker_id,kind)
);
create index if not exists festa_alerts_recipient_idx on public.festa_champions_alerts(recipient_user_id,delivered_at desc);
alter table public.festa_champions_campaigns enable row level security;
alter table public.festa_champions_alerts enable row level security;
revoke all on public.festa_champions_campaigns, public.festa_champions_alerts from public,anon,authenticated;
grant select on public.festa_champions_campaigns, public.festa_champions_alerts to authenticated;
drop policy if exists festa_campaign_read on public.festa_champions_campaigns;
create policy festa_campaign_read on public.festa_champions_campaigns for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.approved and p.access_status='approved')
);
drop policy if exists festa_alert_own_read on public.festa_champions_alerts;
create policy festa_alert_own_read on public.festa_champions_alerts for select to authenticated using (
 recipient_user_id=(select auth.uid()) or public.is_admin((select auth.uid()))
);
create or replace function public.set_festa_champions_campaign(
 _starts_on date,_ends_on date,_active boolean default true
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.is_admin((select auth.uid())) then raise exception 'Apenas o gestor configura a Festa dos Campeões.';end if;
 if _starts_on is null or _ends_on is null or _ends_on<_starts_on then raise exception 'Informe um intervalo válido.';end if;
 if _active then
    update public.festa_champions_campaigns set active=false,updated_at=now() where active=true;
 end if;
 insert into public.festa_champions_campaigns(starts_on,ends_on,active,created_by)
 values(_starts_on,_ends_on,_active,(select auth.uid())) returning id into v_id;
 return v_id;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.set_festa_champions_campaign(date,date,boolean)') IS NOT NULL THEN EXECUTE 'revoke all on function public.set_festa_champions_campaign(date,date,boolean) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_festa_champions_campaign(date,date,boolean)') IS NOT NULL THEN EXECUTE 'grant execute on function public.set_festa_champions_campaign(date,date,boolean) to authenticated'; END IF; END $g$;
