-- Roda em produção com ROLLBACK (dados fictícios). Isolamento por conta dos dados importados: o corretor dono vê o que é dele; o parceiro Fifty vê a mesma
-- venda uma só vez; corretor sem relação não vê nada; gerente e anon não leem os registros preservados nem o mapa da importação.
-- Termina com a linha "RLS IMPORTACAO LEGADA OK".
BEGIN;
DO $$
DECLARE
  d jsonb := $j${"s":[["fx-sale-001","03","Cliente Ficticio Um","500000.00","2026-10-06","1773100000","s","15000.00","04","","","","","Importado do sistema anterior."]],"l":[["fx-lead-001","03","Lead Ficticio Um","12999990000","lead1@example.com","site","a","new","Notas fictícias.","","1773100000","1773100000","new","Website","Importado do sistema anterior."]],"f":[["fx-fin-001","03","e","2026-10-30","p","2026-10-30","gifts","Presente fictício","Importado do sistema anterior.","150.50","1773100000"]],"k":[["lead_contact","fx-sale-001","03","1773100000",{"phone":"12999990000"}],["lead_contact","fx-lead-001","04","1773100000",{"phone":"12988880000"}]],"meta":{"file_hash":"fixture-rls","label":"fixture rls"}}$j$::jsonb;
  b uuid := '88888888-8888-4888-8888-888888888888';
  u3 uuid; u4 uuid; u6 uuid; gerente uuid; n int; msg text;
BEGIN
  u3 := public.legacy_uc('03'); u4 := public.legacy_uc('04'); u6 := public.legacy_uc('06');
  SELECT id INTO gerente FROM public.profiles WHERE assigned_role = 'gerente' AND approved LIMIT 1;
  PERFORM public.legacy_import_apply_c(b, d, false);

  -- dono
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.sales WHERE source_system = 'legado-pocketbase'; IF n <> 1 THEN RAISE EXCEPTION 'FALHA dono não vê a venda (%)', n; END IF;
  SELECT count(*) INTO n FROM public.personal_expenses WHERE import_hash IS NOT NULL; IF n <> 1 THEN RAISE EXCEPTION 'FALHA dono não vê o financeiro (%)', n; END IF;
  SELECT count(*) INTO n FROM public.legacy_import_records WHERE entity = 'lead_contact'; IF n <> 1 THEN RAISE EXCEPTION 'FALHA dono deveria ver só o próprio registro (%)', n; END IF;
  SELECT count(*) INTO n FROM public.legacy_import_map; IF n <> 0 THEN RAISE EXCEPTION 'FALHA corretor leu o mapa da importação'; END IF;
  RESET ROLE;
  -- parceiro Fifty: a mesma venda, uma vez; não vê o financeiro do dono nem o registro do outro
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.sales WHERE source_system = 'legado-pocketbase'; IF n <> 1 THEN RAISE EXCEPTION 'FALHA parceiro Fifty deveria ver a venda uma vez (%)', n; END IF;
  SELECT count(*) INTO n FROM public.personal_expenses WHERE import_hash IS NOT NULL; IF n <> 0 THEN RAISE EXCEPTION 'FALHA parceiro leu financeiro do dono'; END IF;
  SELECT count(*) INTO n FROM public.legacy_import_records WHERE entity = 'lead_contact' AND legacy_id = 'fx-sale-001'; IF n <> 0 THEN RAISE EXCEPTION 'FALHA parceiro leu registro do dono'; END IF;
  RESET ROLE;
  -- corretor sem relação
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u6, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.sales WHERE source_system = 'legado-pocketbase'; IF n <> 0 THEN RAISE EXCEPTION 'FALHA corretor sem relação viu venda importada'; END IF;
  SELECT count(*) INTO n FROM public.leads WHERE 'legado' = ANY (tags); IF n <> 0 THEN RAISE EXCEPTION 'FALHA corretor sem relação viu lead importado'; END IF;
  SELECT count(*) INTO n FROM public.personal_expenses WHERE import_hash IS NOT NULL; IF n <> 0 THEN RAISE EXCEPTION 'FALHA corretor sem relação viu financeiro importado'; END IF;
  SELECT count(*) INTO n FROM public.legacy_import_records; IF n <> 0 THEN RAISE EXCEPTION 'FALHA corretor sem relação leu registros preservados'; END IF;
  RESET ROLE;
  -- gerente (fora da equipe do dono): nem financeiro nem registros preservados
  IF gerente IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', gerente, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM public.personal_expenses WHERE import_hash IS NOT NULL; IF n <> 0 THEN RAISE EXCEPTION 'FALHA gerente leu financeiro de corretor'; END IF;
    SELECT count(*) INTO n FROM public.legacy_import_records; IF n <> 0 THEN RAISE EXCEPTION 'FALHA gerente leu registros preservados'; END IF;
    SELECT count(*) INTO n FROM public.legacy_import_map; IF n <> 0 THEN RAISE EXCEPTION 'FALHA gerente leu o mapa da importação'; END IF;
    RESET ROLE;
  END IF;
  -- anon: nada
  SET LOCAL ROLE anon;
  BEGIN PERFORM 1 FROM public.legacy_import_records LIMIT 1; RAISE EXCEPTION 'FALHA anon leu registros'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.legacy_import_apply_c(b, d, true); RAISE EXCEPTION 'FALHA anon executou a importação'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  -- authenticated não executa as funções do importador
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.legacy_import_apply_c(b, d, true); RAISE EXCEPTION 'FALHA corretor executou a importação'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.legacy_import_rollback(b); RAISE EXCEPTION 'FALHA corretor executou o desfazer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'RLS IMPORTACAO LEGADA OK';
END $$;
ROLLBACK;
