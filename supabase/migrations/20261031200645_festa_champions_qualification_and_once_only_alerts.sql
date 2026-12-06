
create or replace function public.my_festa_champions_progress()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_uid uuid:=(select auth.uid());v_broker uuid;v_campaign public.festa_champions_campaigns%rowtype;
 v_sales numeric:=0;v_vgv numeric:=0;v_caps numeric:=0;v_reference numeric;
 v_eligible boolean:=false;v_via text;
begin
 select p.broker_id into v_broker from public.profiles p
 where p.id=v_uid and p.approved and p.access_status='approved';
 if v_uid is null or v_broker is null then return null; end if;
 select * into v_campaign from public.festa_champions_campaigns c
 where c.active is true order by c.created_at desc limit 1;
 if not found then return null; end if;
 with sale_shares as (
   select u.broker_id,1.0/cardinality(parts.ids) share,s.sale_value
   from public.sales s
   cross join lateral (select array_agg(distinct x) as ids from unnest(
     array[s.broker_id,s.fifty_broker_id]||coalesce(s.seller_partner_ids,'{}'::uuid[])
   ) x where x is not null) parts
   cross join lateral unnest(parts.ids) u(broker_id)
   where s.status::text='signed' and s.sale_date between v_campaign.starts_on and v_campaign.ends_on
 ),sale_metrics as (
   select broker_id,sum(share)::numeric sales_count,sum(sale_value*share)::numeric vgv
   from sale_shares group by broker_id
 ),capture_shares as (
   select u.broker_id,1.0/cardinality(parts.ids) share
   from public.property_captures c
   cross join lateral (select array_agg(distinct x) as ids from unnest(
     array[c.broker_id,c.fifty_broker_id]||coalesce(c.co_broker_ids,'{}'::uuid[])
   ) x where x is not null) parts
   cross join lateral unnest(parts.ids) u(broker_id)
   where c.captured_at between v_campaign.starts_on and v_campaign.ends_on
     and c.property_value>0 and nullif(trim(c.property_code),'') is not null
     and coalesce(c.owner_conflict,false)=false
 ),capture_metrics as (
  select broker_id,sum(share)::numeric cap_count from capture_shares group by broker_id
 )
 select coalesce((select sm.sales_count from sale_metrics sm where sm.broker_id=v_broker),0),
        coalesce((select sm.vgv from sale_metrics sm where sm.broker_id=v_broker),0),
        coalesce((select cm.cap_count from capture_metrics cm where cm.broker_id=v_broker),0),
        (select min(sm.vgv) from sale_metrics sm where sm.sales_count>=12)
 into v_sales,v_vgv,v_caps,v_reference;
 if v_caps>=48 and v_sales>=12 then
   v_eligible:=true;v_via:='12_sales';
 elsif v_caps>=48 and v_reference is not null and v_vgv>=v_reference then
   v_eligible:=true;v_via:='vgv_threshold';
 end if;
 return jsonb_build_object('campaign_id',v_campaign.id,'title',v_campaign.title,
  'starts_on',v_campaign.starts_on,'ends_on',v_campaign.ends_on,
  'broker_id',v_broker,'sales_count',v_sales,'capture_count',v_caps,
  'vgv_own',v_vgv,'has_vgv_reference',v_reference is not null,
  'alternative_met',v_reference is not null and v_vgv>=v_reference,
  'qualified',v_eligible,'qualification_method',v_via,
  'incentive',v_sales>=12 and v_caps<48,
  'captures_missing',greatest(0,48-v_caps),
  'computed_at',now());
end $$;
DO $g$ BEGIN IF to_regprocedure('public.my_festa_champions_progress()') IS NOT NULL THEN EXECUTE 'revoke all on function public.my_festa_champions_progress() from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_festa_champions_progress()') IS NOT NULL THEN EXECUTE 'grant execute on function public.my_festa_champions_progress() to authenticated'; END IF; END $g$;

create or replace function public.claim_my_festa_champions_alert()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_progress jsonb;v_kind text;v_id uuid;v_uid uuid:=(select auth.uid());
begin
 v_progress:=public.my_festa_champions_progress();
 if v_progress is null then return null;end if;
 if (v_progress->>'qualified')::boolean then v_kind:='qualified';
 elsif (v_progress->>'incentive')::boolean then v_kind:='incentive';
 else return null;end if;
 insert into public.festa_champions_alerts(campaign_id,broker_id,recipient_user_id,kind,evidence)
 values((v_progress->>'campaign_id')::uuid,(v_progress->>'broker_id')::uuid,v_uid,v_kind,v_progress)
 on conflict(campaign_id,broker_id,kind) do nothing returning id into v_id;
 if v_id is null then return null;end if;
 return v_progress||jsonb_build_object('alert_id',v_id,'kind',v_kind);
end $$;
DO $g$ BEGIN IF to_regprocedure('public.claim_my_festa_champions_alert()') IS NOT NULL THEN EXECUTE 'revoke all on function public.claim_my_festa_champions_alert() from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.claim_my_festa_champions_alert()') IS NOT NULL THEN EXECUTE 'grant execute on function public.claim_my_festa_champions_alert() to authenticated'; END IF; END $g$;
