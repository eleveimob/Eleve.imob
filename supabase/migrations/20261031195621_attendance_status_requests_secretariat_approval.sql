
create table if not exists public.attendance_status_requests (
 id uuid primary key default gen_random_uuid(),
 entry_id uuid not null references public.attendance_entries(id) on delete restrict,
 broker_id uuid not null references public.brokers(id) on delete restrict,
 requested_by uuid not null references auth.users(id) on delete restrict,
 previous_status public.attendance_status not null,
 desired_status public.attendance_status not null,
 decision text not null default 'pending' check (decision in ('pending','approved','rejected')),
 decided_by uuid references auth.users(id) on delete set null,
 decision_note text,
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 constraint attendance_status_changed check (previous_status <> desired_status)
);
create unique index if not exists attendance_status_pending_one on public.attendance_status_requests(entry_id) where decision='pending';
create index if not exists attendance_status_requests_recent on public.attendance_status_requests(decision,created_at desc);
alter table public.attendance_status_requests enable row level security;
revoke all on public.attendance_status_requests from public,anon,authenticated;
grant select on public.attendance_status_requests to authenticated;
drop policy if exists attendance_status_requests_read on public.attendance_status_requests;
create policy attendance_status_requests_read on public.attendance_status_requests for select to authenticated using (
 requested_by=(select auth.uid()) or (
 exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.approved and p.access_status='approved' and p.assigned_role='administrativo')
 and public.eleve_role_can('attendance',true)
 )
);

create or replace function public.request_my_attendance_status(_desired public.attendance_status)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_entry record; v_uid uuid := (select auth.uid()); v_broker uuid;
begin
 if v_uid is null then raise exception 'Entre na sua conta para solicitar.'; end if;
 select p.broker_id into v_broker from public.profiles p
 where p.id=v_uid and p.approved and p.access_status='approved';
 if v_broker is null then raise exception 'Sua conta não está vinculada a um corretor aprovado.'; end if;
 select e.id,e.status,e.broker_id into v_entry from public.attendance_entries e
 join public.attendance_days d on d.id=e.day_id
 where e.broker_id=v_broker and d.attendance_date=(now() at time zone 'America/Sao_Paulo')::date
 and d.closed_at is null for update of e;
 if not found then raise exception 'Você não participa da roleta ativa de hoje.'; end if;
 if v_entry.status=_desired then raise exception 'Este é o seu status atual.'; end if;
 select r.id into v_id from public.attendance_status_requests r
 where r.entry_id=v_entry.id and r.decision='pending';
 if v_id is not null then raise exception 'Já existe uma solicitação aguardando aprovação.'; end if;
 insert into public.attendance_status_requests(entry_id,broker_id,requested_by,previous_status,desired_status)
 values (v_entry.id,v_broker,v_uid,v_entry.status,_desired) returning id into v_id;
 return v_id;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.request_my_attendance_status(public.attendance_status)') IS NOT NULL THEN EXECUTE 'revoke all on function public.request_my_attendance_status(public.attendance_status) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.request_my_attendance_status(public.attendance_status)') IS NOT NULL THEN EXECUTE 'grant execute on function public.request_my_attendance_status(public.attendance_status) to authenticated'; END IF; END $g$;

create or replace function public.decide_attendance_status_request(_request_id uuid,_approve boolean,_reason text default null)
returns text language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=(select auth.uid()); v_request public.attendance_status_requests%rowtype; v_current public.attendance_status; v_day date; v_closed timestamptz;
begin
 if not exists (
 select 1 from public.profiles p where p.id=v_uid and p.approved and p.access_status='approved' and p.assigned_role='administrativo'
 ) or not public.eleve_role_can('attendance',true)
 then raise exception 'Somente a secretária autorizada pode aprovar ou recusar solicitações.'; end if;
 select * into v_request from public.attendance_status_requests where id=_request_id for update;
 if not found then raise exception 'Solicitação não encontrada.'; end if;
 if v_request.decision<>'pending' then raise exception 'Esta solicitação já foi decidida por outra secretária.'; end if;
 if v_request.requested_by=v_uid then raise exception 'Você não pode aprovar ou recusar sua própria solicitação.'; end if;
 select e.status,d.attendance_date,d.closed_at into v_current,v_day,v_closed
 from public.attendance_entries e join public.attendance_days d on d.id=e.day_id
 where e.id=v_request.entry_id for update of e;
 if v_day is distinct from (now() at time zone 'America/Sao_Paulo')::date or v_closed is not null
 then raise exception 'A roleta desta solicitação já foi encerrada.'; end if;
 if v_current is distinct from v_request.previous_status then
   raise exception 'O status vigente mudou. A solicitação deve ser revisada.'; end if;
 if _approve then
    update public.attendance_entries e set status=v_request.desired_status,
      draw_order=case when v_request.desired_status='absent' then null else draw_order end,
      updated_at=clock_timestamp()
    where e.id=v_request.entry_id;
 end if;
 update public.attendance_status_requests set
   decision=case when _approve then 'approved' else 'rejected' end,
   decided_by=v_uid,decided_at=clock_timestamp(),decision_note=nullif(left(trim(coalesce(_reason,'')),400),'')
 where id=_request_id;
 return case when _approve then 'approved' else 'rejected' end;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.decide_attendance_status_request(uuid,boolean,text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.decide_attendance_status_request(uuid,boolean,text) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.decide_attendance_status_request(uuid,boolean,text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.decide_attendance_status_request(uuid,boolean,text) to authenticated'; END IF; END $g$;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and
 not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='attendance_status_requests')
 then alter publication supabase_realtime add table public.attendance_status_requests; end if;
end $$;
notify pgrst,'reload schema';
