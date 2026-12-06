CREATE OR REPLACE FUNCTION public.rebuild_financial_participant_allocations()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  people uuid[];
  role_name text;
  pool numeric;
  n integer;
  idx integer;
  recipient uuid;
  cumulative numeric;
  alloc numeric;
BEGIN
  SELECT * INTO sale_row FROM public.sales WHERE id=NEW.sale_id;
  DELETE FROM public.financial_participant_allocations WHERE payment_id=NEW.id;
  FOR role_name IN SELECT unnest(ARRAY['venda','captacao','gerencia','coordenacao']) LOOP
    IF role_name='venda' THEN
      people:=ARRAY[sale_row.broker_id] || coalesce(sale_row.seller_partner_ids,'{}'::uuid[]) ||
        CASE WHEN sale_row.fifty_broker_id IS NOT NULL THEN ARRAY[sale_row.fifty_broker_id] ELSE '{}'::uuid[] END;
      pool:=coalesce(NEW.seller_amount,0)+coalesce(NEW.seller_amount_2,0);
    ELSIF role_name='captacao' THEN
      people:=CASE WHEN cardinality(sale_row.captor_broker_ids)>0 THEN sale_row.captor_broker_ids
        ELSE array_remove(ARRAY[NEW.captor_broker_id,NEW.captor_broker_2_id],NULL) END;
      pool:=coalesce(NEW.captor_amount,0)+coalesce(NEW.captor_amount_2,0);
    ELSIF role_name='coordenacao' THEN
      people:=array_remove(ARRAY[NEW.coordinator_broker_id],NULL);
      pool:=coalesce(NEW.coordination_amount,0);
    ELSE
      people:=CASE WHEN cardinality(sale_row.manager_broker_ids)>0 THEN sale_row.manager_broker_ids
        ELSE array_remove(ARRAY[NEW.manager_broker_id],NULL) END;
      pool:=coalesce(NEW.manager_amount,0);
    END IF;
    SELECT coalesce(array_agg(x ORDER BY x),'{}'::uuid[]) INTO people
    FROM (SELECT DISTINCT unnest(people) x) q WHERE x IS NOT NULL;
    n:=cardinality(people);
    IF n=0 THEN CONTINUE; END IF;
    cumulative:=0;
    FOR idx IN 1..n LOOP
      recipient:=people[idx];
      alloc:=CASE WHEN idx=n THEN round(pool-cumulative,2) ELSE round(pool/n,2) END;
      cumulative:=cumulative+alloc;
      INSERT INTO public.financial_participant_allocations(payment_id,sale_id,broker_id,role,amount)
      VALUES(NEW.id,NEW.sale_id,recipient,role_name,greatest(alloc,0));
    END LOOP;
  END LOOP;
  RETURN NEW;
END $function$
;
DROP TRIGGER IF EXISTS trg_rebuild_financial_participants ON public.financial_payments;
CREATE TRIGGER trg_rebuild_financial_participants AFTER INSERT OR UPDATE OF seller_amount,seller_amount_2,captor_amount,captor_amount_2,manager_amount,seller_broker_id,seller_broker_2_id,captor_broker_id,captor_broker_2_id,manager_broker_id,coordinator_broker_id,coordination_amount ON public.financial_payments FOR EACH ROW EXECUTE FUNCTION public.rebuild_financial_participant_allocations();