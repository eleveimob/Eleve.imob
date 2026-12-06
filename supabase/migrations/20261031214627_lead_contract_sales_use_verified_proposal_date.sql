CREATE OR REPLACE FUNCTION public.confirm_lead_document_review(_document_id uuid, _reviewed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=(select auth.uid());
 v_scan public.lead_document_extractions%rowtype;
 v_lead public.leads%rowtype;
 v_linked uuid;v_code text;v_date date;v_proposal date;v_value numeric;
 v_is_staff boolean;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.approved and p.access_status='approved') then raise exception 'Acesso negado.';end if;
 if jsonb_typeof(_reviewed)<>'object' or length(_reviewed::text)>15000 then raise exception 'Confirmação inválida.';end if;
 select * into v_scan from public.lead_document_extractions where document_id=_document_id for update;
 if not found then raise exception 'Execute primeiro a leitura do documento.';end if;
 if v_scan.status='reviewed' then
  if v_scan.target_type='sale_proposal' then select id into v_linked from public.purchase_proposals where lead_document_id=_document_id;
  elsif v_scan.target_type='rental_proposal' then select id into v_linked from public.lead_rental_proposals where lead_document_id=_document_id;
  elsif v_scan.target_type='sale_contract' then select id into v_linked from public.sales where lead_document_id=_document_id;
  else select id into v_linked from public.rentals where lead_document_id=_document_id;
  end if;
  return jsonb_build_object('status','reviewed','target_type',v_scan.target_type,'linked_id',v_linked);
 end if;
 if v_scan.status<>'ready' then raise exception 'Leitura não pronta; reenvie ou revise o arquivo.';end if;
 select * into v_lead from public.leads where id=v_scan.lead_id;
 if not found then raise exception 'Lead não encontrado.';end if;
 if v_lead.owner_broker_id is null then raise exception 'Direcione o lead a um corretor antes do cadastro.';end if;
 v_is_staff:=public.is_admin(v_uid);
 if not (v_is_staff or public.eleve_leads_director()
   or v_lead.owner_broker_id=public.current_broker_id()
   or public.current_broker_id()=any(v_lead.fifty_broker_ids)) then raise exception 'Acesso negado ao lead.';end if;
 if v_scan.target_type in ('sale_contract','rental_contract') and not v_is_staff then
  raise exception 'A confirmação do cadastro de venda/locação exige gestor autorizado.';end if;
 if not exists(select 1 from public.brokers b where b.id=v_lead.owner_broker_id and b.active=true and b.archived_at is null)
 then raise exception 'O responsável do lead precisa estar cadastrado e ativo.';end if;
 v_code:=nullif(left(trim(coalesce(_reviewed->>'property_code','')),40),'');
 if v_scan.target_type in ('sale_contract','rental_contract') and v_code is null then
   raise exception 'Revise e informe o código do imóvel.';end if;
 if v_scan.target_type in ('sale_contract','rental_contract','sale_proposal','rental_proposal') then
  if nullif(_reviewed->>'document_date','') is not null then
    v_date:=(_reviewed->>'document_date')::date;
  end if;
 end if;
 if v_scan.target_type='sale_proposal' then
   if v_lead.transaction<>'venda' then raise exception 'Este lead não é de venda.';end if;
   if v_date is null then raise exception 'Confirme a data da proposta.';end if;
   insert into public.purchase_proposals(
     lead_id,lead_document_id,broker_id,property_code,property_address,buyer_name,seller_name,
     offered_value,down_payment,payment_terms,proposal_date,valid_until,status,notes)
   values(v_lead.id,_document_id,v_lead.owner_broker_id,v_code,
     nullif(left(trim(coalesce(_reviewed->>'property_address','')),500),''),
     nullif(left(trim(coalesce(_reviewed->>'buyer_name','')),200),''),
     nullif(left(trim(coalesce(_reviewed->>'seller_name','')),200),''),
     nullif(_reviewed->>'offered_value','')::numeric,
     nullif(_reviewed->>'down_payment','')::numeric,
     nullif(left(trim(coalesce(_reviewed->>'payment_terms','')),2000),''),
     v_date,nullif(_reviewed->>'valid_until','')::date,
     'formalizada','Origem: proposta do Controle de Leads; dados revisados manualmente.')
   on conflict do nothing returning id into v_linked;
   if v_linked is null then select id into v_linked from public.purchase_proposals where lead_document_id=_document_id;end if;
 elsif v_scan.target_type='rental_proposal' then
   if v_lead.transaction<>'aluguel' then raise exception 'Este lead não é de locação.';end if;
   if v_date is null then raise exception 'Confirme a data da proposta.';end if;
   insert into public.lead_rental_proposals(
     lead_id,lead_document_id,broker_id,tenant_name,property_code,offered_rent_value,
     payment_terms,proposal_date,reviewed_by)
   values(v_lead.id,_document_id,v_lead.owner_broker_id,
    nullif(left(trim(coalesce(_reviewed->>'tenant_name','')),200),''),
    v_code,nullif(_reviewed->>'offered_rent_value','')::numeric,
    nullif(left(trim(coalesce(_reviewed->>'payment_terms','')),2000),''),v_date,v_uid)
   on conflict do nothing returning id into v_linked;
   if v_linked is null then select id into v_linked from public.lead_rental_proposals where lead_document_id=_document_id;end if;
 elsif v_scan.target_type='sale_contract' then
   if v_lead.transaction<>'venda' then raise exception 'Este lead não é de venda.';end if;
   v_value:=nullif(_reviewed->>'sale_value','')::numeric;
   if v_value is null or v_value<=0 then raise exception 'Informe o valor da venda conferido no contrato.';end if;
   if v_date is null then raise exception 'Confirme a data da assinatura do contrato.';end if;
   -- Data da assinatura NÃO determina a competência comercial da venda.
   -- Primeiro utilizar a proposta previamente vinculada ao mesmo lead.
   select p.proposal_date into v_proposal
     from public.purchase_proposals p where p.lead_id=v_lead.id
     order by p.proposal_date desc,p.id limit 1;
   -- Na ausência de proposta vinculada, gestor deve confirmar explicitamente
   -- a data original da proposta (não inferir a assinatura do contrato).
   v_proposal:=coalesce(nullif(_reviewed->>'proposal_date','')::date,v_proposal);
   if v_proposal is null then
     raise exception 'Informe a data original da proposta antes de cadastrar a venda do contrato.';
   end if;
   insert into public.sales(
     lead_id,lead_document_id,source_system,source_id,broker_id,property_code,sale_value,sale_date,proposal_date,status,
     buyer_name,seller_name,property_address,commission_amount,commission_pct,notes)
   values(v_lead.id,_document_id,'lead_document_review',_document_id::text,
     v_lead.owner_broker_id,v_code,v_value,v_proposal,v_proposal,'pending_signature',
     nullif(left(trim(coalesce(_reviewed->>'buyer_name','')),200),''),
     nullif(left(trim(coalesce(_reviewed->>'seller_name','')),200),''),
     nullif(left(trim(coalesce(_reviewed->>'property_address','')),500),''),
     nullif(_reviewed->>'commission_amount','')::numeric,
     nullif(_reviewed->>'commission_pct','')::numeric,
     'Rascunho oriundo do Controle de Leads. Assinatura e participantes exigem validação do gestor.')
   on conflict do nothing returning id into v_linked;
   if v_linked is null then select id into v_linked from public.sales where lead_document_id=_document_id;end if;
 elsif v_scan.target_type='rental_contract' then
   if v_lead.transaction<>'aluguel' then raise exception 'Este lead não é de locação.';end if;
   v_value:=nullif(_reviewed->>'rent_value','')::numeric;
   if v_value is null or v_value<=0 then raise exception 'Informe o aluguel mensal conferido no contrato.';end if;
   if v_date is null then raise exception 'Confirme a data da assinatura.';end if;
   insert into public.rentals(
      lead_id,lead_document_id,source_system,source_id,broker_id,property_code,
      rent_value,contract_date,status,tenant_name,administration,commission_amount,notes)
   values(v_lead.id,_document_id,'lead_document_review',_document_id::text,v_lead.owner_broker_id,
      v_code,v_value,v_date,'pending_signature',
      nullif(left(trim(coalesce(_reviewed->>'tenant_name','')),200),''),
      nullif(_reviewed->>'administration',''),
      nullif(_reviewed->>'commission_amount','')::numeric,
      'Rascunho de locação pendente de validação de assinatura. Sem reconhecimento financeiro.')
   on conflict do nothing returning id into v_linked;
   if v_linked is null then select id into v_linked from public.rentals where lead_document_id=_document_id;end if;
 else raise exception 'Tipo de cadastro inválido.';end if;
 if v_linked is null then raise exception 'Não foi possível criar ou recuperar o cadastro original.';end if;
 update public.lead_document_extractions set
  status='reviewed',reviewed_fields=_reviewed,reviewed_by=v_uid,reviewed_at=now(),updated_at=now()
 where document_id=_document_id;
 return jsonb_build_object('status','reviewed','linked_id',v_linked,'target_type',v_scan.target_type);
end $function$;
