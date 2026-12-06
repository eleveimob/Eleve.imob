-- Roda em produção com ROLLBACK e termina com a linha "CAPTURA LOCACAO OK". Finalidade da captação (venda | locação | venda e locação).
BEGIN;
DO $$
DECLARE
  b uuid; u uuid; adm uuid; l_sale uuid; l_rent uuid; l_both uuid; sid uuid; n int; code text; msg text;
  base jsonb;
BEGIN
  SELECT id INTO b FROM public.brokers WHERE active LIMIT 1;
  SELECT id INTO u FROM auth.users LIMIT 1;
  SELECT user_id INTO adm FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  code := 'ZZT' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  base := jsonb_build_object('propertyStreet', 'Rua Teste', 'propertyNumber', '1', 'propertyNeighborhood', 'Centro', 'propertyCity', 'Caraguatatuba', 'propertyState', 'sp',
    'propertyZip', '11660000', 'iptuValue', 100, 'iptuCode', 'X', 'registryNumber', '1', 'ownerName', 'Proprietario Teste', 'ownerRg', '1', 'ownerCpf', '00000000000',
    'ownerPhone', '12999990000', 'ownerEmail', 'teste@example.com', 'ownerStreet', 'Rua', 'ownerNumber', '1', 'ownerNeighborhood', 'Centro', 'ownerCity', 'Caraguatatuba',
    'ownerState', 'SP', 'ownerZip', '11660000', 'signatureDataUrl', 'data:image/png;base64,AAAA', 'selfieDataUrl', 'data:image/png;base64,BBBB');

  -- links antigos continuam venda
  IF EXISTS (SELECT 1 FROM public.capture_authorization_links WHERE kind <> 'sale' AND created_at < now() - interval '1 minute') THEN RAISE EXCEPTION 'FALHA: link antigo mudou de finalidade'; END IF;

  -- finalidade inválida é recusada (pela RPC, como administrador)
  IF adm IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    BEGIN PERFORM public.create_capture_authorization_link('x', b, NULL, 'lixo'); RAISE EXCEPTION 'FALHA: finalidade inválida aceita'; EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'FALHA%' THEN RAISE; END IF; END;
    -- chamadas antigas (2 e 3 argumentos) e nova resolvem sem ambiguidade
    PERFORM public.create_capture_authorization_link('x', b);
    PERFORM public.create_capture_authorization_link('x', b, NULL);
    PERFORM public.create_capture_authorization_link('x', b, NULL, 'rental');
  END IF;

  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, kind, expires_at) VALUES (u, b, 'Corretor', 'sale', now() + interval '1 day') RETURNING id INTO l_sale;
  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, kind, expires_at) VALUES (u, b, 'Corretor', 'rental', now() + interval '1 day') RETURNING id INTO l_rent;
  INSERT INTO public.capture_authorization_links (created_by, seller_broker_id, seller_name, kind, expires_at) VALUES (u, b, 'Corretor', 'both', now() + interval '1 day') RETURNING id INTO l_both;

  -- venda: exige valor do imóvel; aluguel enviado é ignorado
  BEGIN PERFORM public.submit_capture_authorization_by_id(l_sale, base); RAISE EXCEPTION 'FALHA: venda sem valor aceita'; EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'FALHA%' THEN RAISE; END IF; END;
  PERFORM public.submit_capture_authorization_by_id(l_sale, base || jsonb_build_object('propertyValue', 500000, 'rentValue', 3000));
  IF (SELECT rent_value FROM public.capture_authorization_submissions WHERE link_id = l_sale) IS NOT NULL THEN RAISE EXCEPTION 'FALHA: link de venda guardou aluguel'; END IF;
  -- uso único
  BEGIN PERFORM public.submit_capture_authorization_by_id(l_sale, base || jsonb_build_object('propertyValue', 500000)); RAISE EXCEPTION 'FALHA: reenvio aceito'; EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'FALHA%' THEN RAISE; END IF; END;

  -- locação: exige aluguel; não exige valor de venda; nasce pendente com property_value 0
  BEGIN PERFORM public.submit_capture_authorization_by_id(l_rent, base); RAISE EXCEPTION 'FALHA: locação sem aluguel aceita'; EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'FALHA%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.submit_capture_authorization_by_id(l_rent, base || jsonb_build_object('rentValue', 0)); RAISE EXCEPTION 'FALHA: aluguel zero aceito'; EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'FALHA%' THEN RAISE; END IF; END;
  PERFORM public.submit_capture_authorization_by_id(l_rent, base || jsonb_build_object('rentValue', 2800, 'acceptedGuarantees', jsonb_build_array('fiador', 'pix'), 'minLeaseMonths', 30, 'furnished', true));
  SELECT count(*) INTO n FROM public.property_captures WHERE authorization_link_id = l_rent AND purpose = 'rental' AND property_value = 0 AND rent_value = 2800 AND approval_status = 'pending';
  IF n <> 1 THEN RAISE EXCEPTION 'FALHA: captação de locação não nasceu pendente (%)', n; END IF;
  IF (SELECT accepted_guarantees FROM public.capture_authorization_submissions WHERE link_id = l_rent) <> ARRAY['fiador'] THEN RAISE EXCEPTION 'FALHA: garantia inválida não foi filtrada'; END IF;

  -- venda e locação: duas captações do mesmo link, uma de cada finalidade
  PERFORM public.submit_capture_authorization_by_id(l_both, base || jsonb_build_object('propertyValue', 700000, 'rentValue', 3500));
  SELECT count(*) INTO n FROM public.property_captures WHERE authorization_link_id = l_both;
  IF n <> 2 THEN RAISE EXCEPTION 'FALHA: venda e locação deveriam gerar 2 captações (%)', n; END IF;

  -- duplicidade por finalidade: duas de locação do mesmo imóvel não; venda + locação sim
  INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose, rent_value) VALUES (b, code, 0, 'rental', 1000);
  BEGIN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose, rent_value) VALUES (b, code, 0, 'rental', 1200);
    RAISE EXCEPTION 'FALHA: duas locações ativas do mesmo imóvel';
  EXCEPTION WHEN SQLSTATE 'VD002' THEN NULL; END;
  INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose) VALUES (b, code, 400000, 'sale');
  BEGIN
    INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose) VALUES (b, code, 410000, 'sale');
    RAISE EXCEPTION 'FALHA: duas vendas ativas do mesmo imóvel';
  EXCEPTION WHEN SQLSTATE 'VD002' THEN NULL; END;
  IF adm IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    IF NOT (public.check_capture_duplicate(code, NULL, 'rental') ->> 'exists')::boolean THEN RAISE EXCEPTION 'FALHA: check não achou locação'; END IF;
    IF (public.check_capture_duplicate(code || 'X9', NULL, 'rental') ->> 'exists')::boolean THEN RAISE EXCEPTION 'FALHA: check achou código inexistente'; END IF;
  END IF;
  -- constraint: captação de venda não aceita aluguel; locação não aceita aluguel inválido
  BEGIN INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose, rent_value) VALUES (b, code || 'S', 1, 'sale', 100); RAISE EXCEPTION 'FALHA: venda com aluguel'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.property_captures (broker_id, property_code, property_value, purpose, rent_value) VALUES (b, code || 'R', 0, 'rental', -5); RAISE EXCEPTION 'FALHA: aluguel negativo'; EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE EXCEPTION 'CAPTURA LOCACAO OK (desfeito de propósito)';
END $$;
ROLLBACK;
