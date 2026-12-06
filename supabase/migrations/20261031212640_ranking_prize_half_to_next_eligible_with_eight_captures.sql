CREATE OR REPLACE FUNCTION public.preview_ranking_prize(_year integer, _month integer, _category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_target integer; v_company_sales integer; v_budget numeric(14,2);
 v_rows jsonb:='[]'::jsonb; v_item jsonb; v_leader jsonb; v_next jsonb;
 v_first_count numeric; v_first_vgv numeric; v_next_count numeric; v_next_vgv numeric;
 v_top_tie boolean:=false; v_next_tie boolean:=false; v_state text:='clear';
 v_allocations jsonb:='[]'::jsonb; v_pending numeric(14,2):=0;
 v_closed boolean;
begin
 if (select auth.uid()) is null or not public.is_admin((select auth.uid())) then
  raise exception 'Somente o gestor visualiza valores e simulações de premiação.'; end if;
 if _year not between 2000 and 2200 or _month not between 1 and 12 or _category not in ('count','vgv') then
  raise exception 'Período ou categoria inválidos.'; end if;
 v_closed := (make_date(_year,_month,1) < date_trunc('month',now() at time zone 'America/Sao_Paulo')::date);
 select c.sales_target into v_target from public.company_monthly_goals c where c.year=_year and c.month=_month;
 select count(*)::integer into v_company_sales from public.sales s
 where s.status::text='signed' and extract(year from s.sale_date)::integer=_year and extract(month from s.sale_date)::integer=_month;
 v_budget := case when coalesce(v_target,0)<=0 then 0
             when v_company_sales >= v_target then 3000 else 1500 end;
 with sale_shares as (
    select u.broker_id, (1.0/cardinality(p.ids))::numeric as share, s.sale_value
    from public.sales s
    cross join lateral (
      select array_agg(distinct x) as ids from unnest(
        array[s.broker_id] || coalesce(s.seller_partner_ids,'{}'::uuid[]) ||
        case when coalesce(s.is_fifty,false) and s.fifty_broker_id is not null
        then array[s.fifty_broker_id] else '{}'::uuid[] end
      ) as x where x is not null
    ) p
    cross join lateral unnest(p.ids) as u(broker_id)
    where s.status::text='signed' and extract(year from s.sale_date)::integer=_year and extract(month from s.sale_date)::integer=_month
  ),
  sales_by_broker as (
    select broker_id,sum(share)::numeric sales_count,sum(sale_value*share)::numeric vgv
    from sale_shares group by broker_id
  ),
  capture_shares as (
    select u.broker_id, (1.0/cardinality(p.ids))::numeric as share
    from public.property_captures c
    cross join lateral (
      select array_agg(distinct x) as ids from unnest(
         array[c.broker_id] || coalesce(c.co_broker_ids,'{}'::uuid[]) || array_remove(array[c.fifty_broker_id],null)
      ) as x where x is not null
    ) p
    cross join lateral unnest(p.ids) as u(broker_id)
    where extract(year from c.captured_at)::integer=_year and extract(month from c.captured_at)::integer=_month
     and coalesce(c.owner_conflict,false)=false and c.property_value>0 and nullif(trim(c.property_code),'') is not null
  ),
  captures_by_broker as (
    select broker_id,sum(share)::numeric capture_count from capture_shares group by broker_id
  ),
  combined as (
    select b.id,b.name::text broker_name,
      coalesce(s.sales_count,0)::numeric sales_count,coalesce(s.vgv,0)::numeric vgv,
      coalesce(c.capture_count,0)::numeric capture_count
    from public.brokers b
    left join sales_by_broker s on s.broker_id=b.id
    left join captures_by_broker c on c.broker_id=b.id
    where b.active is true and b.archived_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
     'broker_id',id,'broker_name',broker_name,'sales_count',sales_count,
     'vgv',vgv,'capture_count',capture_count
  ) order by
    case when _category='count' then sales_count else vgv end desc,
    case when _category='count' then vgv else sales_count end desc,
    broker_name,id),'[]'::jsonb)
  into v_rows from combined where sales_count>0;
 for v_item in select value from jsonb_array_elements(v_rows) loop
   if v_leader is null then
     v_leader:=v_item;
     v_first_count:=(v_item->>'sales_count')::numeric;
     v_first_vgv:=(v_item->>'vgv')::numeric;
   elsif (v_item->>'sales_count')::numeric=v_first_count
     and (v_item->>'vgv')::numeric=v_first_vgv then v_top_tie:=true;
   elsif v_next is null and (v_item->>'capture_count')::numeric>=8 then
     v_next:=v_item;
     v_next_count:=(v_item->>'sales_count')::numeric;
     v_next_vgv:=(v_item->>'vgv')::numeric;
   elsif v_next is not null and (v_item->>'capture_count')::numeric>=8
      and (v_item->>'sales_count')::numeric=v_next_count and (v_item->>'vgv')::numeric=v_next_vgv then
     v_next_tie:=true;
   end if;
 end loop;
 if coalesce(v_target,0)<=0 then v_state:='missing_goal'; v_pending:=0;
 elsif v_leader is null then v_state:='no_winner'; v_pending:=v_budget;
 elsif v_top_tie then v_state:='tie'; v_pending:=v_budget;
 elsif (v_leader->>'capture_count')::numeric>=8 then
   v_allocations:=jsonb_build_array(jsonb_build_object('broker_id',v_leader->>'broker_id','broker_name',v_leader->>'broker_name','amount',v_budget,'status','simulated'));
 elsif v_next is null then
   v_state:='no_eligible';
   v_pending:=v_budget-round(v_budget*0.50,2);
   v_allocations:=jsonb_build_array(jsonb_build_object('broker_id',v_leader->>'broker_id','broker_name',v_leader->>'broker_name','amount',round(v_budget*0.50,2),'share_pct',50,'role','leader','capture_count',v_leader->'capture_count','status','simulated'));
 elsif v_next_tie then
   v_state:='tie';
   v_pending:=v_budget-round(v_budget*0.50,2);
   v_allocations:=jsonb_build_array(jsonb_build_object('broker_id',v_leader->>'broker_id','broker_name',v_leader->>'broker_name','amount',round(v_budget*0.50,2),'share_pct',50,'role','leader','capture_count',v_leader->'capture_count','status','simulated'));
 else
   -- Campeão com menos de 8 captações: 50% para o campeão e 50% para o
   -- próximo corretor da classificação com pelo menos 8 captações válidas.
   v_pending:=0;
   v_allocations:=jsonb_build_array(jsonb_build_object('broker_id',v_leader->>'broker_id','broker_name',v_leader->>'broker_name','amount',round(v_budget*0.50,2),'share_pct',50,'role','leader','capture_count',v_leader->'capture_count','status','simulated'),jsonb_build_object('broker_id',v_next->>'broker_id','broker_name',v_next->>'broker_name','amount',v_budget-round(v_budget*0.50,2),'share_pct',50,'role','next_eligible','capture_count',v_next->'capture_count','status','simulated'));
 end if;
 if not v_closed and v_state='clear' then v_state:='provisional'; end if;
 return jsonb_build_object(
   'year',_year,'month',_month,'category',_category,'company_goal',v_target,'company_sales',v_company_sales,
   'goal_met',case when coalesce(v_target,0)>0 then v_company_sales>=v_target else null end,
   'budget',v_budget,'leader',v_leader,'next_eligible',v_next,'minimum_monthly_captures',8,'split_rule','leader_50_next_eligible_50','candidates',v_rows,'allocations',v_allocations,
   'pending_amount',v_pending,'state',v_state,'period_closed',v_closed,
   'computed_at',now()
 );
end $function$;

ALTER TABLE public.monthly_goals ALTER COLUMN captures_target SET DEFAULT 8;
CREATE OR REPLACE FUNCTION public.enforce_monthly_capture_target_eight()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  NEW.captures_target := 8;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS monthly_capture_target_eight ON public.monthly_goals;
CREATE TRIGGER monthly_capture_target_eight BEFORE INSERT OR UPDATE OF captures_target ON public.monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.enforce_monthly_capture_target_eight();
DO $g$ BEGIN IF to_regprocedure('public.enforce_monthly_capture_target_eight()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_monthly_capture_target_eight() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
COMMENT ON COLUMN public.monthly_goals.captures_target IS
'Meta individual mensal fixa: 8 créditos válidos de captação; compartilhamentos contam proporcionalmente.';
