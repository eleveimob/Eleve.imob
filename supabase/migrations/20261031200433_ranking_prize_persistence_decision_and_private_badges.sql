
create or replace function public.save_ranking_prize_simulation(_year integer,_month integer,_category text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_preview jsonb;
begin
 if not public.is_admin((select auth.uid())) then raise exception 'Apenas gestor'; end if;
 v_preview:=public.preview_ranking_prize(_year,_month,_category);
 if exists(select 1 from public.ranking_prize_snapshots
           where year=_year and month=_month and category=_category and status in ('approved','received')) then
  raise exception 'Prêmio aprovado/recebido exige retificação administrativa, não nova simulação.';
 end if;
 insert into public.ranking_prize_snapshots(year,month,category,simulation,status,updated_at)
 values(_year,_month,_category,v_preview,
    case when v_preview->>'state' in ('clear','provisional') then 'simulated' else 'pending_definition' end,now())
 on conflict(year,month,category) do update
 set simulation=excluded.simulation,status=excluded.status,updated_at=now();
 insert into public.ranking_prize_events(year,month,category,action,actor,details)
 values(_year,_month,_category,'simulated',(select auth.uid()),jsonb_build_object('state',v_preview->>'state','budget',v_preview->'budget','pending_amount',v_preview->'pending_amount'));
 return v_preview;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.save_ranking_prize_simulation(integer,integer,text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.save_ranking_prize_simulation(integer,integer,text) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_ranking_prize_simulation(integer,integer,text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.save_ranking_prize_simulation(integer,integer,text) to authenticated'; END IF; END $g$;

create or replace function public.set_ranking_prize_status(
 _year integer,_month integer,_category text,_target text,_description text,
 _usage_date date default null,_proof text default null
) returns void language plpgsql security definer set search_path='' as $$
declare v_row public.ranking_prize_snapshots%rowtype; v_current jsonb;
begin
 if not public.is_admin((select auth.uid())) then raise exception 'Apenas gestor'; end if;
 if _target not in ('approved','received') then raise exception 'Estado inválido'; end if;
 select * into v_row from public.ranking_prize_snapshots
 where year=_year and month=_month and category=_category for update;
 if not found then raise exception 'Salve uma simulação antes de aprovar.'; end if;
 if _target='approved' then
   if v_row.status<>'simulated' or v_row.simulation->>'state'<>'clear'
       or v_row.simulation->>'period_closed'<>'true'
       or coalesce(v_row.simulation->>'pending_amount','0')::numeric<>0 then
     raise exception 'Apenas simulação sem pendências, de período fechado, pode ser aprovada.';
   end if;
   v_current:=public.preview_ranking_prize(_year,_month,_category);
   if v_current->>'state'<>'clear'
      or v_current->'allocations' is distinct from v_row.simulation->'allocations'
      or v_current->'budget' is distinct from v_row.simulation->'budget'
      or v_current->'company_sales' is distinct from v_row.simulation->'company_sales' then
     raise exception 'Os dados mudaram desde a simulação. Atualize antes de aprovar.';
   end if;
   if length(trim(coalesce(_description,'')))<10 then raise exception 'Descreva a premiação com pelo menos 10 caracteres.'; end if;
   update public.ranking_prize_snapshots set
     status='approved',description=trim(_description),usage_date=_usage_date,
     approved_by=(select auth.uid()),approved_at=now(),updated_at=now()
   where year=_year and month=_month and category=_category;
 else
   if v_row.status<>'approved' then raise exception 'Só marque recebido após aprovação.'; end if;
   if length(trim(coalesce(_proof,'')))<10 then raise exception 'Registre a comprovação de entrega (mínimo 10 caracteres).'; end if;
   update public.ranking_prize_snapshots set
     status='received',received_by=(select auth.uid()),received_at=now(),updated_at=now()
   where year=_year and month=_month and category=_category;
 end if;
 insert into public.ranking_prize_events(year,month,category,action,actor,details)
 values(_year,_month,_category,_target,(select auth.uid()),
   jsonb_build_object('description',left(coalesce(_description,''),2000),'usage_date',_usage_date,'proof',left(coalesce(_proof,''),2000)));
end $$;
DO $g$ BEGIN IF to_regprocedure('public.set_ranking_prize_status(integer,integer,text,text,text,date,text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.set_ranking_prize_status(integer,integer,text,text,text,date,text) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.set_ranking_prize_status(integer,integer,text,text,text,date,text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.set_ranking_prize_status(integer,integer,text,text,text,date,text) to authenticated'; END IF; END $g$;

create or replace function public.my_ranking_prize_status(_year integer,_month integer)
returns table(category text,status text,amount numeric,partner_names text[],usage_date date,received_at timestamptz)
language sql stable security definer set search_path='' as $$
 select s.category,s.status,(a.val->>'amount')::numeric,
   array(select other.val->>'broker_name' from jsonb_array_elements(s.simulation->'allocations') other(val)
      where other.val->>'broker_id'<>public.current_broker_id()::text),
   s.usage_date,s.received_at
 from public.ranking_prize_snapshots s
 cross join lateral jsonb_array_elements(s.simulation->'allocations') a(val)
 where s.year=_year and s.month=_month and a.val->>'broker_id'=public.current_broker_id()::text
   and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.approved and p.access_status='approved')
 order by s.category;
$$;
DO $g$ BEGIN IF to_regprocedure('public.my_ranking_prize_status(integer,integer)') IS NOT NULL THEN EXECUTE 'revoke all on function public.my_ranking_prize_status(integer,integer) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_ranking_prize_status(integer,integer)') IS NOT NULL THEN EXECUTE 'grant execute on function public.my_ranking_prize_status(integer,integer) to authenticated'; END IF; END $g$;
