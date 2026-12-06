-- Roda em produção com ROLLBACK. Link público de captação: só vale o UUID completo ou o código completo (AUT- + 10 hex).
BEGIN;
DO $$
DECLARE l uuid; code text; n int;
BEGIN
  SELECT id, public_code INTO l, code FROM public.capture_authorization_links LIMIT 1;
  IF l IS NULL THEN RAISE NOTICE 'sem link para testar'; RETURN; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(code); IF n <> 1 THEN RAISE EXCEPTION 'FALHA: código completo não resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(lower(code)); IF n <> 1 THEN RAISE EXCEPTION 'FALHA: código em minúsculas não resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(l::text); IF n <> 1 THEN RAISE EXCEPTION 'FALHA: uuid completo não resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(substr(code, 1, 8)); IF n <> 0 THEN RAISE EXCEPTION 'FALHA: prefixo do código resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(substr(replace(l::text, '-', ''), 1, 8)); IF n <> 0 THEN RAISE EXCEPTION 'FALHA: prefixo do id resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link('AUT-%'); IF n <> 0 THEN RAISE EXCEPTION 'FALHA: curinga resolve'; END IF;
  SELECT count(*) INTO n FROM public.get_public_capture_authorization_link(''' OR 1=1 --'); IF n <> 0 THEN RAISE EXCEPTION 'FALHA: injeção resolve'; END IF;
  BEGIN PERFORM public.submit_capture_authorization(substr(code, 1, 8), '{}'::jsonb); RAISE EXCEPTION 'FALHA: envio por prefixo aceito';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FALHA%' THEN RAISE; END IF; END;
  -- locação ligada à captação de origem
  PERFORM 1 FROM information_schema.columns WHERE table_name = 'rentals' AND column_name = 'capture_id'; IF NOT FOUND THEN RAISE EXCEPTION 'FALHA: rentals.capture_id ausente'; END IF;
  RAISE NOTICE 'CODIGO LINK OK';
END $$;
ROLLBACK;
