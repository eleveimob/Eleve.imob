
create or replace function public.submit_lead_document_extraction(
 _document_id uuid,_target_type text,_fields jsonb,_evidence jsonb default '[]'::jsonb,
 _warnings jsonb default '[]'::jsonb,_error text default null
) returns void language plpgsql security definer set search_path='' as $$
declare v_doc public.lead_documents%rowtype;v_lead public.leads%rowtype;v_uid uuid:=(select auth.uid());
begin
 if v_uid is null then raise exception 'Faça login.';end if;
 select * into v_doc from public.lead_documents where id=_document_id;
 if not found then raise exception 'Anexo não localizado.';end if;
 select * into v_lead from public.leads where id=v_doc.lead_id;
 if not found or not exists(select 1 from public.profiles p
    where p.id=v_uid and p.approved=true and p.access_status='approved') then
   raise exception 'Acesso não autorizado.';end if;
 if not (public.is_admin(v_uid) or public.eleve_leads_director()
       or v_lead.owner_broker_id=public.current_broker_id()
       or public.current_broker_id()=any(v_lead.fifty_broker_ids)) then
   raise exception 'Você não participa deste lead.'; end if;
 if (_target_type='sale_proposal' and (v_doc.kind<>'proposal' or v_lead.transaction<>'venda'))
  or (_target_type='rental_proposal' and (v_doc.kind<>'proposal' or v_lead.transaction<>'aluguel'))
  or (_target_type='sale_contract' and (v_doc.kind<>'contract' or v_lead.transaction<>'venda'))
  or (_target_type='rental_contract' and (v_doc.kind<>'contract' or v_lead.transaction<>'aluguel'))
  or _target_type not in ('sale_proposal','rental_proposal','sale_contract','rental_contract') then
   raise exception 'Tipo de documento incompatível com o lead.';end if;
 if jsonb_typeof(_fields)<>'object' or length(_fields::text)>16000
    or jsonb_typeof(_evidence)<>'array' or length(_evidence::text)>10000
    or jsonb_typeof(_warnings)<>'array' or length(_warnings::text)>5000 then
   raise exception 'Dados de extração inválidos ou excessivos.';end if;
 insert into public.lead_document_extractions(document_id,lead_id,target_type,status,extracted_fields,evidence,warnings,error_message,created_by)
 values(_document_id,v_doc.lead_id,_target_type,case when _error is null then 'ready' else 'failed' end,
        _fields,_evidence,_warnings,left(_error,400),v_uid)
 on conflict(document_id) do update set
  status=excluded.status,extracted_fields=excluded.extracted_fields,
  evidence=excluded.evidence,warnings=excluded.warnings,error_message=excluded.error_message,updated_at=now()
 where public.lead_document_extractions.status<>'reviewed'
  and public.lead_document_extractions.target_type=excluded.target_type;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.submit_lead_document_extraction(uuid,text,jsonb,jsonb,jsonb,text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.submit_lead_document_extraction(uuid,text,jsonb,jsonb,jsonb,text) from public,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.submit_lead_document_extraction(uuid,text,jsonb,jsonb,jsonb,text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.submit_lead_document_extraction(uuid,text,jsonb,jsonb,jsonb,text) to authenticated'; END IF; END $g$;
