-- Competência comercial: período de 6 do mês a 5 do mês seguinte.
-- Locações, contratos e despesas financeiras continuam com calendário original.

-- dashboard_company_ticket_average
CREATE OR REPLACE FUNCTION public.dashboard_company_ticket_average(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _average numeric;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Período inválido';
  END IF;
  SELECT round(avg(s.sale_value)::numeric, 2)
    INTO _average FROM public.sales s
    WHERE s.status::text = 'signed'
      AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
      AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month);
  RETURN _average;
END;
$function$
;

-- dashboard_top_three_sales
CREATE OR REPLACE FUNCTION public.dashboard_top_three_sales(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(broker_id uuid, broker_name text, ranking_position bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT (
    public.is_admin((SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.approved IS TRUE AND p.access_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;
  IF _year NOT BETWEEN 2000 AND 2200
     OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Período inválido';
  END IF;

  -- Mesmos participantes de saleBrokerIds (src/lib/ranking.ts): corretor
  -- principal, Fifty ativo e todos os seller_partner_ids, sem duplicações.
  RETURN QUERY
  WITH shares AS (
    SELECT u.broker_id,
      1::numeric / cardinality(participants.ids) AS share,
      s.sale_value
    FROM public.sales s
    CROSS JOIN LATERAL (
      SELECT array_agg(DISTINCT id) AS ids
      FROM unnest(
        array[s.broker_id]
        || CASE WHEN s.is_fifty AND s.fifty_broker_id IS NOT NULL
                THEN array[s.fifty_broker_id] ELSE '{}'::uuid[] END
        || coalesce(s.seller_partner_ids,'{}'::uuid[])
      ) AS id
      WHERE id IS NOT NULL
    ) participants
    CROSS JOIN LATERAL unnest(participants.ids) u(broker_id)
    WHERE s.status::text = 'signed'
      AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
      AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month)
  ),
  credits AS (
    SELECT b.id, b.name::text AS name,
      coalesce(sum(sh.share),0)::numeric AS count,
      coalesce(sum(sh.share * sh.sale_value),0)::numeric AS vgv
    FROM public.brokers b
    LEFT JOIN shares sh ON sh.broker_id = b.id
    WHERE b.active IS TRUE AND b.archived_at IS NULL
    GROUP BY b.id,b.name
  ),
  ranked AS (
    SELECT c.id,c.name,c.count,c.vgv,
      rank() OVER (ORDER BY c.count DESC,c.vgv DESC) AS place
    FROM credits c
  )
  SELECT r.id,r.name,r.place
  FROM ranked r WHERE r.count>0
  ORDER BY r.count DESC,r.vgv DESC,r.name,r.id
  LIMIT 3;
END
$function$
;

-- manager_broker_detail
CREATE OR REPLACE FUNCTION public.manager_broker_detail(_broker_id uuid, _year integer, _month integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  d0 date := make_date(_year, _month, 1);
  d1 date := (make_date(_year, _month, 1) + interval '1 month')::date;
  result jsonb;
BEGIN
  IF NOT public.eleve_manages_broker(_broker_id) THEN
    RAISE EXCEPTION 'Você não gerencia este corretor.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'broker', (SELECT jsonb_build_object('id', b.id, 'name', b.name, 'photo_url', b.photo_url) FROM public.brokers b WHERE b.id = _broker_id),
    'sales', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'sale_date', x.sale_date, 'sale_value', x.sale_value, 'status', x.status, 'is_fifty', x.is_fifty, 'buyer_name', x.buyer_name) ORDER BY x.sale_date DESC)
      FROM public.sales x WHERE x.sale_date >= (d0 + interval '5 days') AND x.sale_date < (d1 + interval '5 days') AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'property_address', x.property_address, 'proposal_date', x.proposal_date, 'offered_value', x.offered_value, 'asking_value', x.asking_value, 'down_payment', x.down_payment, 'payment_terms', x.payment_terms, 'valid_until', x.valid_until, 'seller_name', x.seller_name, 'notes', x.notes, 'attachment_path', x.attachment_path, 'attachment_name', x.attachment_name, 'status', x.status, 'buyer_name', x.buyer_name, 'is_fifty', x.is_fifty) ORDER BY x.proposal_date DESC)
      FROM public.purchase_proposals x WHERE x.proposal_date >= d0 AND x.proposal_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'captured_at', x.captured_at, 'property_value', x.property_value, 'is_fifty', x.is_fifty) ORDER BY x.captured_at DESC)
      FROM public.property_captures x WHERE x.captured_at >= (d0 + interval '5 days') AND x.captured_at < (d1 + interval '5 days') AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id OR _broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$function$
;

-- manager_team_overview
CREATE OR REPLACE FUNCTION public.manager_team_overview(_year integer, _month integer)
 RETURNS TABLE(team_id uuid, team_name text, manager_broker_id uuid, manager_name text, broker_id uuid, broker_name text, photo_url text, sales_count integer, sales_value numeric, proposals_count integer, proposals_value numeric, captures_count integer, captures_value numeric, presence_days integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH period AS (
    SELECT make_date(_year, _month, 1) AS d0, (make_date(_year, _month, 1) + interval '1 month')::date AS d1
  ), scope AS (
    SELECT t.id AS team_id, t.name AS team_name, t.manager_broker_id, mg.name AS manager_name,
           b.id AS broker_id, b.name AS broker_name, b.photo_url
    FROM public.management_teams t
    JOIN public.management_team_members m ON m.team_id = t.id
    JOIN public.brokers b ON b.id = m.broker_id
    LEFT JOIN public.brokers mg ON mg.id = t.manager_broker_id
    WHERE t.active AND public.eleve_manages_team(t.id)
  )
  SELECT s.team_id, s.team_name, s.manager_broker_id, s.manager_name, s.broker_id, s.broker_name, s.photo_url,
    COALESCE((SELECT count(*) FROM public.sales x, period p WHERE x.status = 'signed' AND x.sale_date >= (p.d0 + interval '5 days') AND x.sale_date < (p.d1 + interval '5 days') AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0)::integer,
    COALESCE((SELECT sum(x.sale_value * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.sales x, period p WHERE x.status = 'signed' AND x.sale_date >= (p.d0 + interval '5 days') AND x.sale_date < (p.d1 + interval '5 days') AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.purchase_proposals x, period p WHERE x.proposal_date >= p.d0 AND x.proposal_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0)::integer,
    COALESCE((SELECT sum(COALESCE(x.offered_value, 0) * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.purchase_proposals x, period p WHERE x.proposal_date >= p.d0 AND x.proposal_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.property_captures x, period p WHERE x.captured_at >= (p.d0 + interval '5 days') AND x.captured_at < (p.d1 + interval '5 days') AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id OR s.broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), 0)::integer,
    COALESCE((SELECT sum(x.property_value * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.property_captures x, period p WHERE x.captured_at >= (p.d0 + interval '5 days') AND x.captured_at < (p.d1 + interval '5 days') AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.attendance_entries e JOIN public.attendance_days d ON d.id = e.day_id, period p WHERE e.broker_id = s.broker_id AND e.status <> 'absent' AND d.attendance_date >= p.d0 AND d.attendance_date < p.d1), 0)::integer
  FROM scope s
  ORDER BY s.team_name, s.broker_name;
$function$
;

-- my_financial_results
CREATE OR REPLACE FUNCTION public.my_financial_results(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(payment_id uuid, sale_id uuid, property_code text, sale_date date, payment_status text, paid_at timestamp with time zone, roles text[], own_amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at,
  array_agg(CASE a.role WHEN 'venda' THEN 'Corretor vendedor'
     WHEN 'captacao' THEN 'Captador' WHEN 'coordenacao' THEN 'Coordenação' ELSE 'Gerência' END ORDER BY a.role),
  sum(a.amount)::numeric
 FROM public.financial_participant_allocations a
 JOIN public.financial_payments fp ON fp.id=a.payment_id
 JOIN public.sales s ON s.id=a.sale_id
 WHERE a.broker_id=public.current_broker_id() AND
   extract(year from public.commercial_competence(s.sale_date))::integer = _year AND
   (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month)
 GROUP BY fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at
 ORDER BY s.sale_date DESC;
$function$
;

-- my_financial_role_totals
CREATE OR REPLACE FUNCTION public.my_financial_role_totals(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(role text, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT a.role, sum(a.amount)::numeric
  FROM public.financial_participant_allocations a
  JOIN public.sales s ON s.id = a.sale_id
  WHERE a.broker_id = public.current_broker_id()
    AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
    AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month)
  GROUP BY a.role
  ORDER BY a.role
$function$
;

-- my_ranking_position
CREATE OR REPLACE FUNCTION public.my_ranking_position(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH credits AS (
    SELECT
      b.id AS broker_id,
      coalesce(sum(c.share) FILTER (WHERE c.status = 'signed'), 0) AS signed_count,
      coalesce(sum(c.share * c.sale_value) FILTER (WHERE c.status = 'signed'), 0) AS signed_vgv
    FROM public.brokers b
    LEFT JOIN LATERAL (
      SELECT
        s.status::text AS status,
        s.sale_value,
        CASE
          WHEN s.broker_id = b.id THEN CASE WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id IS NOT NULL THEN 0.5 ELSE 1 END
          WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id = b.id THEN 0.5
          ELSE 0
        END AS share
      FROM public.sales s
      WHERE (s.broker_id = b.id OR s.fifty_broker_id = b.id)
        AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
        AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month)
    ) c ON true
    GROUP BY b.id
  ),
  ranked AS (
    SELECT
      broker_id,
      signed_count,
      signed_vgv,
      rank() OVER (ORDER BY signed_count DESC, signed_vgv DESC) AS sales_position,
      rank() OVER (ORDER BY signed_vgv DESC, signed_count DESC) AS vgv_position
    FROM credits
  )
  SELECT jsonb_build_object(
    'sales_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.sales_position END,
    'vgv_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.vgv_position END,
    'ranked_brokers', (SELECT count(*) FROM credits WHERE signed_count > 0 OR signed_vgv > 0),
    'total_brokers', (SELECT count(*) FROM credits),
    'signed_count', r.signed_count,
    'signed_vgv', r.signed_vgv
  )
  FROM ranked r
  WHERE r.broker_id = public.current_broker_id();
$function$
;

-- preview_ranking_prize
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
 v_closed := ((make_date(_year,_month,6) + interval '1 month')::date <= (now() at time zone 'America/Sao_Paulo')::date);
 select c.sales_target into v_target from public.company_monthly_goals c where c.year=_year and c.month=_month;
 select count(*)::integer into v_company_sales from public.sales s
 where s.status::text='signed' and extract(year from public.commercial_competence(s.sale_date))::integer = _year and extract(month from public.commercial_competence(s.sale_date))::integer = _month;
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
    where s.status::text='signed' and extract(year from public.commercial_competence(s.sale_date))::integer = _year and extract(month from public.commercial_competence(s.sale_date))::integer = _month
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
    where extract(year from public.commercial_competence(c.captured_at))::integer = _year and extract(month from public.commercial_competence(c.captured_at))::integer = _month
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
     'vgv',vgv,'capture_count',round(capture_count,12)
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
   elsif v_next is null and (v_item->>'capture_count')::numeric >= (8::numeric - 0.000000001::numeric) then
     v_next:=v_item;
     v_next_count:=(v_item->>'sales_count')::numeric;
     v_next_vgv:=(v_item->>'vgv')::numeric;
   elsif v_next is not null and (v_item->>'capture_count')::numeric >= (8::numeric - 0.000000001::numeric)
      and (v_item->>'sales_count')::numeric=v_next_count and (v_item->>'vgv')::numeric=v_next_vgv then
     v_next_tie:=true;
   end if;
 end loop;
 if coalesce(v_target,0)<=0 then v_state:='missing_goal'; v_pending:=0;
 elsif v_leader is null then v_state:='no_winner'; v_pending:=v_budget;
 elsif v_top_tie then v_state:='tie'; v_pending:=v_budget;
 elsif (v_leader->>'capture_count')::numeric >= (8::numeric - 0.000000001::numeric) then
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
end $function$
;

-- ranking_summary
CREATE OR REPLACE FUNCTION public.ranking_summary(_year integer, _month integer DEFAULT NULL::integer)
 RETURNS TABLE(broker_id uuid, signed_count numeric, signed_vgv numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH relevant_sales AS (
    SELECT s.* FROM public.sales s
    WHERE s.status::text = 'signed'
      AND extract(year from public.commercial_competence(s.sale_date))::integer = _year
      AND (_month IS NULL OR extract(month from public.commercial_competence(s.sale_date))::integer = _month)
  ),
  credits AS (
    SELECT s.broker_id,
      CASE WHEN s.is_fifty = true AND s.fifty_broker_id IS NOT NULL THEN 0.5::numeric ELSE 1::numeric END AS sale_credit,
      s.sale_value * CASE WHEN s.is_fifty = true AND s.fifty_broker_id IS NOT NULL THEN 0.5::numeric ELSE 1::numeric END AS vgv_credit
    FROM relevant_sales s
    UNION ALL
    SELECT s.fifty_broker_id, 0.5::numeric, s.sale_value * 0.5::numeric
    FROM relevant_sales s
    WHERE s.is_fifty = true AND s.fifty_broker_id IS NOT NULL AND s.fifty_broker_id <> s.broker_id
  )
  SELECT b.id, coalesce(sum(c.sale_credit), 0)::numeric, coalesce(sum(c.vgv_credit), 0)::numeric
  FROM public.brokers b
  LEFT JOIN credits c ON c.broker_id = b.id
  WHERE b.active = true AND (public.is_admin() OR b.id = public.current_broker_id())
  GROUP BY b.id;
$function$
;
