-- Teste de RLS: o gerente lê vendas e locações da PRÓPRIA equipe só pelas visões team_sales / team_rentals, que não têm comissão.
-- Rode DEPOIS de aplicar 20261112130000_manager_team_views_without_commission.sql. Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
-- A última linha deve ser EQUIPE SEM COMISSAO OK.

BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; RAISE NOTICE 'ok: %', _name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(_name text, _sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ok: % (%)', _name, SQLERRM; RETURN; END; RAISE EXCEPTION 'FALHOU: % deveria ter sido recusado', _name; END $$;
CREATE FUNCTION pg_temp.n(_sql text) RETURNS integer LANGUAGE plpgsql AS $$ DECLARE r integer; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','gerA@teste.invalid'),('00000000-0000-4000-8000-0000000000b1','authenticated','authenticated','gerB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a9','authenticated','authenticated','secr@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger A',true),('00000000-0000-4000-8000-0000000000d1','Ger B',true),('00000000-0000-4000-8000-0000000000c2','Cor A',true),('00000000-0000-4000-8000-0000000000d2','Cor B',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000d1' WHERE id='00000000-0000-4000-8000-0000000000b1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d2' WHERE id='00000000-0000-4000-8000-0000000000b2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='administrativo' WHERE id='00000000-0000-4000-8000-0000000000a9';
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role='gerente' WHERE u.email IN ('gerA@teste.invalid','gerB@teste.invalid') AND r.page_key NOT IN ('schedules','whatsapp','market','leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role='administrativo' WHERE u.email='secr@teste.invalid' AND r.page_key NOT IN ('schedules','whatsapp','market','leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) SELECT id,'sales',false FROM auth.users WHERE email IN ('corA@teste.invalid','corB@teste.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.management_teams (id, name, manager_broker_id, active) VALUES ('00000000-0000-4000-8000-0000000000e1','Eq A','00000000-0000-4000-8000-0000000000c1',true),('00000000-0000-4000-8000-0000000000e2','Eq B','00000000-0000-4000-8000-0000000000d1',true);
INSERT INTO public.management_team_members (team_id, broker_id) VALUES ('00000000-0000-4000-8000-0000000000e1','00000000-0000-4000-8000-0000000000c2'),('00000000-0000-4000-8000-0000000000e2','00000000-0000-4000-8000-0000000000d2');
INSERT INTO public.sales (id, broker_id, property_code, sale_value, sale_date, status, commission_amount, commission_pct, commission_due_date) VALUES
 ('00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000c2','TST-A',500000,current_date,'signed',30000,6,current_date),
 ('00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000d2','TST-B',700000,current_date,'signed',42000,6,current_date);
INSERT INTO public.rentals (id, broker_id, property_code, rent_value, contract_date, status, commission_amount) VALUES
 ('00000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000c2','TST-LA',3000,current_date,'pending_signature',3000),
 ('00000000-0000-4000-8000-0000000000f4','00000000-0000-4000-8000-0000000000d2','TST-LB',2500,current_date,'pending_signature',2500);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.expect('gerente A NÃO lê a tabela sales da equipe (nem as comissões)', pg_temp.n('SELECT count(*) FROM public.sales') = 0);
SELECT pg_temp.expect('gerente A NÃO lê a tabela rentals da equipe', pg_temp.n('SELECT count(*) FROM public.rentals') = 0);
SELECT pg_temp.expect('gerente A vê a venda da própria equipe pela visão', pg_temp.n('SELECT count(*) FROM public.team_sales WHERE property_code = ''TST-A''') = 1);
SELECT pg_temp.expect('gerente A NÃO vê a venda da equipe B pela visão', pg_temp.n('SELECT count(*) FROM public.team_sales WHERE property_code = ''TST-B''') = 0);
SELECT pg_temp.expect('gerente A vê a locação da própria equipe e não a da B', pg_temp.n('SELECT count(*) FROM public.team_rentals WHERE property_code = ''TST-LA''') = 1 AND pg_temp.n('SELECT count(*) FROM public.team_rentals WHERE property_code = ''TST-LB''') = 0);
SELECT pg_temp.expect_error('a visão da equipe não tem commission_amount', 'SELECT commission_amount FROM public.team_sales');
SELECT pg_temp.expect_error('a visão da equipe não tem commission_pct', 'SELECT commission_pct FROM public.team_sales');
SELECT pg_temp.expect_error('a visão da equipe não tem commission_due_date', 'SELECT commission_due_date FROM public.team_sales');
SELECT pg_temp.expect_error('a visão de locações não tem commission_amount', 'SELECT commission_amount FROM public.team_rentals');
SELECT pg_temp.expect_error('a visão da equipe é somente leitura: UPDATE recusado', 'UPDATE public.team_sales SET sale_value = 1');
SELECT pg_temp.expect_error('a visão da equipe é somente leitura: DELETE recusado', 'DELETE FROM public.team_sales');
SELECT pg_temp.expect_error('a visão da equipe é somente leitura: INSERT recusado', 'INSERT INTO public.team_sales (broker_id, property_code, sale_value, sale_date, status) VALUES (''00000000-0000-4000-8000-0000000000c2'', ''X'', 1, current_date, ''signed'')');
SELECT pg_temp.expect_error('a visão de locações é somente leitura: UPDATE recusado', 'UPDATE public.team_rentals SET rent_value = 1');
SELECT pg_temp.expect_error('a visão de locações é somente leitura: DELETE recusado', 'DELETE FROM public.team_rentals');
SELECT pg_temp.expect_error('a visão da equipe não expõe o contrato', 'SELECT contract_path FROM public.team_sales');
SELECT pg_temp.expect('gerente A NÃO prevê recebíveis da equipe (my_receivables_forecast)', pg_temp.n('SELECT count(*) FROM public.my_receivables_forecast()') = 0);
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('corretor A lê a própria venda e a própria comissão', pg_temp.n('SELECT count(*) FROM public.sales WHERE property_code = ''TST-A'' AND commission_amount = 30000') = 1);
SELECT pg_temp.expect('corretor A NÃO lê a venda do corretor B', pg_temp.n('SELECT count(*) FROM public.sales WHERE property_code = ''TST-B''') = 0);
SELECT pg_temp.expect('corretor A NÃO usa a visão da equipe', pg_temp.n('SELECT count(*) FROM public.team_sales') = 0);
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a9');
SELECT pg_temp.expect('secretária NÃO usa a visão da equipe', pg_temp.n('SELECT count(*) FROM public.team_sales') = 0 AND pg_temp.n('SELECT count(*) FROM public.team_rentals') = 0);
RESET ROLE;

SELECT 'EQUIPE SEM COMISSAO OK' AS resultado;
ROLLBACK;
