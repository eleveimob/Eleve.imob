-- Roda em produção com ROLLBACK. Verifica o tipo da proposta (compra | locação) e a marcação pelo link de locação.
BEGIN;
DO $$
DECLARE b uuid; u uuid; p uuid; l uuid; k text; r numeric; o numeric;
BEGIN
  SELECT id INTO b FROM public.brokers LIMIT 1;
  SELECT id INTO u FROM auth.users LIMIT 1;
  -- propostas antigas continuam compra
  IF EXISTS (SELECT 1 FROM public.purchase_proposals WHERE kind <> 'compra' AND rent_value IS NULL) THEN RAISE EXCEPTION 'FALHA: locação sem aluguel'; END IF;
  -- compra com campo de locação é recusada
  BEGIN
    INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, rent_value) VALUES (b, current_date, 'compra', 1000);
    RAISE EXCEPTION 'FALHA: compra aceitou aluguel';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- tipo inválido, prazo inválido e garantia inválida são recusados
  BEGIN INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind) VALUES (b, current_date, 'x'); RAISE EXCEPTION 'FALHA: tipo inválido'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, rent_value, lease_months) VALUES (b, current_date, 'locacao', 1000, 0); RAISE EXCEPTION 'FALHA: prazo 0'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, rent_value, guarantee) VALUES (b, current_date, 'locacao', 1000, 'pix'); RAISE EXCEPTION 'FALHA: garantia inválida'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- locação válida
  INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, rent_value, lease_months, guarantee, administration)
  VALUES (b, current_date, 'locacao', 2500, 30, 'fiador', 'com');
  -- gatilho do link: proposta nascida de um link de locação vira locação, com o valor movido para o aluguel
  INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, offered_value) VALUES (b, current_date, 'compra', 3200) RETURNING id INTO p;
  INSERT INTO public.proposal_links (kind, broker_id, token_hash, code_hash, created_by, proponent_name, expires_at)
  VALUES ('rental', b, 'teste-' || gen_random_uuid(), 'teste-' || gen_random_uuid(), u, 'Proponente Teste', now() + interval '1 day') RETURNING id INTO l;
  UPDATE public.proposal_links SET proposal_id = p WHERE id = l;
  SELECT kind, rent_value, offered_value INTO k, r, o FROM public.purchase_proposals WHERE id = p;
  IF k <> 'locacao' OR r <> 3200 OR o IS NOT NULL THEN RAISE EXCEPTION 'FALHA: gatilho do link de locação (% % %)', k, r, o; END IF;
  -- link de compra não é alterado
  INSERT INTO public.purchase_proposals (broker_id, proposal_date, kind, offered_value) VALUES (b, current_date, 'compra', 500000) RETURNING id INTO p;
  INSERT INTO public.proposal_links (kind, broker_id, token_hash, code_hash, created_by, proponent_name, expires_at)
  VALUES ('purchase', b, 'teste-' || gen_random_uuid(), 'teste-' || gen_random_uuid(), u, 'Proponente Teste', now() + interval '1 day') RETURNING id INTO l;
  UPDATE public.proposal_links SET proposal_id = p WHERE id = l;
  SELECT kind, rent_value, offered_value INTO k, r, o FROM public.purchase_proposals WHERE id = p;
  IF k <> 'compra' OR r IS NOT NULL OR o <> 500000 THEN RAISE EXCEPTION 'FALHA: link de compra foi alterado'; END IF;
  RAISE NOTICE 'PROPOSTA LOCACAO OK';
END $$;
ROLLBACK;
