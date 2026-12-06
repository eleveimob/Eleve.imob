-- Roda em produção com ROLLBACK. Todo corretor aprovado consegue lançar proposta (compra e locação), venda, locação e captação (venda e locação)
-- em nome próprio. Termina com "CORRETORES TESTADOS: N  FALHAS: nenhuma".
BEGIN;
DO $$
DECLARE r record; fails text := ''; code text; msg text; n int := 0;
BEGIN
  FOR r IN SELECT p.id uid, p.broker_id, p.full_name FROM public.profiles p WHERE p.approved AND p.access_status='approved' AND p.assigned_role IN ('corretor','broker') AND p.broker_id IS NOT NULL ORDER BY p.full_name LOOP
    n := n + 1;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    code := 'ZZ' || substr(replace(gen_random_uuid()::text,'-',''),1,8);
    BEGIN INSERT INTO public.purchase_proposals (broker_id, property_code, buyer_name, kind, offered_value, proposal_date, status) VALUES (r.broker_id, code, 'T', 'compra', 100000, current_date, 'formalizada');
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' proposta-compra: ' || msg || E'\n'; END;
    BEGIN INSERT INTO public.purchase_proposals (broker_id, property_code, buyer_name, kind, rent_value, lease_months, proposal_date, status) VALUES (r.broker_id, code || 'L', 'T', 'locacao', 2000, 30, current_date, 'formalizada');
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' proposta-locacao: ' || msg || E'\n'; END;
    BEGIN INSERT INTO public.sales (broker_id, property_code, sale_date, sale_value, status) VALUES (r.broker_id, code, current_date, 100000, 'pending_signature');
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' venda: ' || msg || E'\n'; END;
    BEGIN INSERT INTO public.rentals (broker_id, property_code, contract_date, rent_value, status) VALUES (r.broker_id, code, current_date, 2000, 'pending_signature');
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' locacao: ' || msg || E'\n'; END;
    BEGIN INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose) VALUES (r.broker_id, code, 100000, 'sale');
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' captacao-venda: ' || msg || E'\n'; END;
    BEGIN INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose, rent_value) VALUES (r.broker_id, code, 0, 'rental', 2000);
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; fails := fails || r.full_name || ' captacao-locacao: ' || msg || E'\n'; END;
    -- em nome de OUTRO corretor, nunca (contas com papel de administrador, como o do dono, são exceção legítima)
    IF NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = r.uid AND ur.role = 'admin') THEN BEGIN INSERT INTO public.rentals (broker_id, property_code, contract_date, rent_value, status) VALUES ((SELECT id FROM public.brokers WHERE id <> r.broker_id LIMIT 1), code || 'X', current_date, 1, 'pending_signature');
      fails := fails || r.full_name || ' conseguiu lançar locação em nome de outro' || E'\n';
    EXCEPTION WHEN OTHERS THEN NULL; END; END IF;
    -- locação já "assinada" também não: a equipe confirma
    BEGIN INSERT INTO public.rentals (broker_id, property_code, contract_date, rent_value, status) VALUES (r.broker_id, code || 'S', current_date, 1, 'signed');
      fails := fails || r.full_name || ' conseguiu lançar locação já assinada' || E'\n';
    EXCEPTION WHEN OTHERS THEN NULL; END;
    RESET ROLE;
  END LOOP;
  RAISE EXCEPTION 'CORRETORES TESTADOS: %  FALHAS: %', n, CASE WHEN fails = '' THEN 'nenhuma' ELSE E'\n' || fails END;
END $$;
ROLLBACK;
