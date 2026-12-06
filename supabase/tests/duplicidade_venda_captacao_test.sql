-- Bloqueio de duplicidade (20261118160836_block_duplicate_sales_captures.sql). Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; END $$;
CREATE FUNCTION pg_temp.n(_sql text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN 'sem erro'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || '|' || SQLERRM; END $$;

-- Duplicidades antigas que já existem no banco: precisam continuar iguais e editáveis.
CREATE TEMP TABLE _legacy AS SELECT count(*) AS grupos FROM (SELECT 1 FROM public.sales WHERE status <> 'cancelled' GROUP BY public.normalize_property_code(property_code) HAVING count(*) > 1 AND public.normalize_property_code(property_code) IS NOT NULL) g;
GRANT SELECT ON _legacy TO PUBLIC;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','a@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','b@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a3','authenticated','authenticated','c@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000b1','Ana Teste',true),('00000000-0000-4000-8000-0000000000b2','Bruno Teste',true),('00000000-0000-4000-8000-0000000000b3','Carla Teste',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000b1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000b2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000b3' WHERE id='00000000-0000-4000-8000-0000000000a3';
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, p.k, true FROM auth.users u CROSS JOIN (VALUES ('sales'),('captures')) p(k) WHERE u.email LIKE '%@teste.invalid';

-- Venda Fifty: Ana lança com Bruno; vale para os dois, e quem tenta lançar de novo é bloqueado.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
INSERT INTO public.sales (id, broker_id, property_code, sale_value, sale_date, status, is_fifty, fifty_broker_id) VALUES ('00000000-0000-4000-8000-0000000000c1','00000000-0000-4000-8000-0000000000b1','ZZ-0777',500000,current_date,'pending_signature',true,'00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect('Ana lançou a venda Fifty com Bruno', pg_temp.n($q$select count(*) from public.sales where id='00000000-0000-4000-8000-0000000000c1'$q$)=1);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('Bruno (parceiro) enxerga a venda', pg_temp.n($q$select count(*) from public.sales where id='00000000-0000-4000-8000-0000000000c1'$q$)=1);
SELECT pg_temp.expect('Bruno tentando lançar de novo: VD001 e mensagem de quem já faz parte', pg_temp.err($q$insert into public.sales (broker_id, property_code, sale_value, sale_date, status) values ('00000000-0000-4000-8000-0000000000b2','zz 777',500000,current_date,'pending_signature')$q$) LIKE 'VD001|Esta venda já foi lançada em % por Ana Teste e você faz parte dela.%');
SELECT pg_temp.expect('check antecipado diz que é parte e devolve a venda', (public.check_sale_duplicate('ZZ777')->>'is_party')::boolean AND (public.check_sale_duplicate('ZZ777')->>'sale_id') = '00000000-0000-4000-8000-0000000000c1');

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.expect('Carla (terceira) não enxerga a venda', pg_temp.n($q$select count(*) from public.sales where id='00000000-0000-4000-8000-0000000000c1'$q$)=0);
SELECT pg_temp.expect('Carla é bloqueada e a mensagem não revela valor nem comprador', pg_temp.err($q$insert into public.sales (broker_id, property_code, sale_value, sale_date, status) values ('00000000-0000-4000-8000-0000000000b3','ZZ0777',1,current_date,'pending_signature')$q$) LIKE 'VD001|Esta venda já foi lançada por Ana Teste em %Se você participou%' AND public.check_sale_duplicate('ZZ-777')->>'sale_id' IS NULL AND public.check_sale_duplicate('ZZ-777')::text NOT LIKE '%500000%');
SELECT pg_temp.expect('Carla lança outro imóvel normalmente', pg_temp.err($q$insert into public.sales (id, broker_id, property_code, sale_value, sale_date, status) values ('00000000-0000-4000-8000-0000000000c2','00000000-0000-4000-8000-0000000000b3','ZZ-888',1,current_date,'pending_signature')$q$)='sem erro');
SELECT pg_temp.expect('trocar o código para um que já existe é bloqueado', pg_temp.err($q$update public.sales set property_code='zz.777' where id='00000000-0000-4000-8000-0000000000c2'$q$) LIKE 'VD001|%');
SELECT pg_temp.expect('editar outra coisa na própria venda continua livre', pg_temp.err($q$update public.sales set notes='ok' where id='00000000-0000-4000-8000-0000000000c2'$q$)='sem erro');

-- Cancelada (distrato) libera o imóvel; reativar a cancelada duplicaria e é bloqueado.
RESET ROLE;
UPDATE public.sales SET status='cancelled' WHERE id='00000000-0000-4000-8000-0000000000c1';
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.expect('venda cancelada libera o imóvel', pg_temp.err($q$insert into public.sales (id, broker_id, property_code, sale_value, sale_date, status) values ('00000000-0000-4000-8000-0000000000c3','00000000-0000-4000-8000-0000000000b3','ZZ-777',1,current_date,'pending_signature')$q$)='sem erro');
RESET ROLE;
SELECT pg_temp.expect('reativar a cancelada (duplicaria) é bloqueado', pg_temp.err($q$update public.sales set status='pending_signature' where id='00000000-0000-4000-8000-0000000000c1'$q$) LIKE 'VD001|%');
SELECT pg_temp.expect('duplicidades LEGADAS seguem iguais e editáveis',
  (SELECT count(*) FROM (SELECT 1 FROM public.sales WHERE status <> 'cancelled' AND public.normalize_property_code(property_code) NOT IN ('ZZ777','ZZ888') GROUP BY public.normalize_property_code(property_code) HAVING count(*) > 1) g) = (SELECT grupos FROM _legacy)
  AND pg_temp.err($q$update public.sales set notes = notes where public.normalize_property_code(property_code) IN (SELECT public.normalize_property_code(property_code) FROM public.sales WHERE status <> 'cancelled' GROUP BY 1 HAVING count(*) > 1)$q$) = 'sem erro');

-- Captações (o corretor cadastra pela rotina de aprovação; aqui a primeira entra pelo dono do banco e o gatilho vale do mesmo jeito).
RESET ROLE;
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at, is_fifty, fifty_broker_id) VALUES ('00000000-0000-4000-8000-0000000000d1','00000000-0000-4000-8000-0000000000b1','CAP-0900',300000,current_date,true,'00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('Bruno enxerga a captação Fifty', pg_temp.n($q$select count(*) from public.property_captures where id='00000000-0000-4000-8000-0000000000d1'$q$)=1);
SELECT pg_temp.expect('Bruno lançando a mesma captação: VD002 com mensagem de parte', pg_temp.err($q$insert into public.property_captures (broker_id, property_code, property_value, captured_at) values ('00000000-0000-4000-8000-0000000000b2','cap 900',1,current_date)$q$) LIKE 'VD002|Esta captação já foi lançada em % por Ana Teste e você faz parte dela.%');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.expect('Carla: VD002 sem revelar dados', pg_temp.err($q$insert into public.property_captures (broker_id, property_code, property_value, captured_at) values ('00000000-0000-4000-8000-0000000000b3','CAP900',1,current_date)$q$) LIKE 'VD002|Esta captação já foi lançada por Ana Teste em %');
SELECT pg_temp.expect('Carla não enxerga a captação alheia', pg_temp.n($q$select count(*) from public.property_captures where id='00000000-0000-4000-8000-0000000000d1'$q$)=0);
-- Variações que a revisão adversarial achou (20261118170338): todas precisam dar o mesmo código normalizado.
SELECT pg_temp.expect('variações do mesmo código normalizam igual', (SELECT count(DISTINCT public.normalize_property_code(v)) = 1 FROM (VALUES ('AP302'),('AP 3-02'),('Ap-0-302'),('ap.0302'),('AＰ３０２'),('АP302'),('ÁP 302'),('A P 3 0 2')) t(v)));
SELECT 'todos os testes passaram' AS resultado;
ROLLBACK;
