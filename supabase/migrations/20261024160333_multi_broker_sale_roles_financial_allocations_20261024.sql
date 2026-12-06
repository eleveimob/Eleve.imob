-- O negócio é único; participantes pertencem à venda, sem duplicar VGV.
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS seller_partner_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS captor_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS manager_broker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];
CREATE INDEX IF NOT EXISTS idx_sales_seller_partners ON public.sales USING gin(seller_partner_ids);
CREATE INDEX IF NOT EXISTS idx_sales_captors ON public.sales USING gin(captor_broker_ids);
CREATE INDEX IF NOT EXISTS idx_sales_managers ON public.sales USING gin(manager_broker_ids);

-- Colunas preenchidas apenas por gestor e equipe autorizada; vendedor continua sendo dono da própria venda.
CREATE POLICY eleve_sale_participants_read ON public.sales FOR SELECT TO authenticated
USING (
  public.has_page_access('sales', false) AND
  (
    broker_id = public.current_broker_id()
    OR fifty_broker_id = public.current_broker_id()
    OR public.current_broker_id() = ANY(seller_partner_ids)
    OR public.current_broker_id() = ANY(captor_broker_ids)
    OR public.current_broker_id() = ANY(manager_broker_ids)
  )
);

-- Uma captação existente poderá ser compartilhada sem criar outra captação artificial.
CREATE POLICY eleve_capture_participant_read ON public.property_captures FOR SELECT TO authenticated
USING (
  public.has_page_access('captures', false) AND
  public.eleve_approved_broker_id() = ANY(coalesce(co_broker_ids,'{}'::uuid[]))
);

CREATE OR REPLACE FUNCTION public.sync_sale_captors_to_existing_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- Não produz cadastro fictício. Apenas registra participantes de captações já cadastradas.
  IF cardinality(NEW.captor_broker_ids)>0 AND NEW.property_code IS NOT NULL THEN
    UPDATE public.property_captures c
       SET co_broker_ids = (
          SELECT coalesce(array_agg(DISTINCT x), '{}'::uuid[])
          FROM unnest(coalesce(c.co_broker_ids,'{}'::uuid[]) || NEW.captor_broker_ids) x
          WHERE x <> c.broker_id AND x IS DISTINCT FROM c.fifty_broker_id
       ),updated_at=now()
      WHERE upper(trim(c.property_code)) = upper(trim(NEW.property_code));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_sale_captors_to_capture ON public.sales;
CREATE TRIGGER trg_sync_sale_captors_to_capture AFTER INSERT OR UPDATE OF captor_broker_ids,property_code ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.sync_sale_captors_to_existing_capture();
DO $g$ BEGIN IF to_regprocedure('public.sync_sale_captors_to_existing_capture()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sync_sale_captors_to_existing_capture() FROM PUBLIC,anon,authenticated'; END IF; END $g$;

-- Cálculo financeiro por pessoa. Partes são distribuídas sem repetir o total das categorias.
CREATE TABLE IF NOT EXISTS public.financial_participant_allocations (
 payment_id uuid NOT NULL REFERENCES public.financial_payments(id) ON DELETE CASCADE,
 sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
 broker_id uuid NOT NULL REFERENCES public.brokers(id),
 role text NOT NULL CHECK(role IN ('venda','captacao','gerencia')),
 amount numeric(14,2) NOT NULL CHECK(amount>=0),
 PRIMARY KEY(payment_id,broker_id,role)
);
CREATE INDEX IF NOT EXISTS idx_allocation_broker ON public.financial_participant_allocations(broker_id,sale_id);
ALTER TABLE public.financial_participant_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY eleve_allocations_admin ON public.financial_participant_allocations
 FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY eleve_allocations_self_read ON public.financial_participant_allocations
 FOR SELECT TO authenticated USING (broker_id = public.current_broker_id());
GRANT SELECT ON public.financial_participant_allocations TO authenticated;

CREATE OR REPLACE FUNCTION public.rebuild_financial_participant_allocations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
  FOR role_name IN SELECT unnest(ARRAY['venda','captacao','gerencia']) LOOP
    IF role_name='venda' THEN
      people:=ARRAY[sale_row.broker_id] || coalesce(sale_row.seller_partner_ids,'{}'::uuid[]) ||
        CASE WHEN sale_row.fifty_broker_id IS NOT NULL THEN ARRAY[sale_row.fifty_broker_id] ELSE '{}'::uuid[] END;
      pool:=coalesce(NEW.seller_amount,0)+coalesce(NEW.seller_amount_2,0);
    ELSIF role_name='captacao' THEN
      people:=CASE WHEN cardinality(sale_row.captor_broker_ids)>0 THEN sale_row.captor_broker_ids
        ELSE array_remove(ARRAY[NEW.captor_broker_id,NEW.captor_broker_2_id],NULL) END;
      pool:=coalesce(NEW.captor_amount,0)+coalesce(NEW.captor_amount_2,0);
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
END $$;
DROP TRIGGER IF EXISTS trg_rebuild_financial_participants ON public.financial_payments;
CREATE TRIGGER trg_rebuild_financial_participants AFTER INSERT OR UPDATE OF seller_amount,seller_amount_2,captor_amount,captor_amount_2,manager_amount,
seller_broker_id,seller_broker_2_id,captor_broker_id,captor_broker_2_id,manager_broker_id
ON public.financial_payments FOR EACH ROW EXECUTE FUNCTION public.rebuild_financial_participant_allocations();
DO $g$ BEGIN IF to_regprocedure('public.rebuild_financial_participant_allocations()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.rebuild_financial_participant_allocations() FROM PUBLIC,anon,authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.resync_allocations_for_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE fp public.financial_payments%ROWTYPE;
BEGIN
  FOR fp IN SELECT * FROM public.financial_payments WHERE sale_id=NEW.id LOOP
    PERFORM public.rebuild_financial_participant_allocations_for_id(fp.id);
  END LOOP;
  RETURN NEW;
END $$;
-- Using the payment trigger for recomputation when participants change;
-- trigger below is installed only after defining its safe helper.
CREATE OR REPLACE FUNCTION public.rebuild_financial_participant_allocations_for_id(_payment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE payment public.financial_payments%ROWTYPE;
BEGIN
  SELECT * INTO payment FROM public.financial_payments WHERE id=_payment_id;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.financial_payments SET manager_amount=manager_amount WHERE id=_payment_id;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.rebuild_financial_participant_allocations_for_id(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.rebuild_financial_participant_allocations_for_id(uuid) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS trg_resync_sale_allocations ON public.sales;
CREATE TRIGGER trg_resync_sale_allocations AFTER UPDATE OF seller_partner_ids,captor_broker_ids,manager_broker_ids,fifty_broker_id ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.resync_allocations_for_sale();
DO $g$ BEGIN IF to_regprocedure('public.resync_allocations_for_sale()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.resync_allocations_for_sale() FROM PUBLIC,anon,authenticated'; END IF; END $g$;

-- Histórico: a partir de agora participações são rastreáveis inclusive em pagamentos legados.
UPDATE public.financial_payments SET manager_amount=manager_amount;

-- Não concede acesso geral ao financeiro corporativo: devolve somente parcelas do próprio broker.
CREATE OR REPLACE FUNCTION public.my_financial_results(_year integer,_month integer DEFAULT NULL)
RETURNS TABLE(payment_id uuid,sale_id uuid,property_code text,sale_date date,payment_status text,paid_at timestamptz,roles text[],own_amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at,
  array_agg(CASE a.role WHEN 'venda' THEN 'Corretor vendedor'
     WHEN 'captacao' THEN 'Captador' ELSE 'Gerência' END ORDER BY a.role),
  sum(a.amount)::numeric
 FROM public.financial_participant_allocations a
 JOIN public.financial_payments fp ON fp.id=a.payment_id
 JOIN public.sales s ON s.id=a.sale_id
 WHERE a.broker_id=public.current_broker_id() AND
   extract(year FROM s.sale_date)::integer=_year AND
   (_month IS NULL OR extract(month FROM s.sale_date)::integer=_month)
 GROUP BY fp.id,s.id,s.property_code,s.sale_date,fp.payment_status,fp.paid_at
 ORDER BY s.sale_date DESC;
$$;
DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer,integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_financial_results(integer,integer) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer,integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_financial_results(integer,integer) TO authenticated'; END IF; END $g$;
