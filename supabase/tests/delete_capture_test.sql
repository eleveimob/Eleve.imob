-- Excluir captação: Gestor exclui qualquer uma; corretor dono e gerente da equipe só excluem a que ainda não conta; outros não excluem.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK. Rode DEPOIS de 20261112180000_delete_capture.sql. A última linha deve ser DELETE CAPTURE OK.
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
 ('00000000-0000-4000-8000-0000000000a0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','gerA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger A',true),('00000000-0000-4000-8000-0000000000c2','Cor A',true),('00000000-0000-4000-8000-0000000000d2','Cor B',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor' WHERE id='00000000-0000-4000-8000-0000000000a0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d2' WHERE id='00000000-0000-4000-8000-0000000000b2';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000a0','admin');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role='gerente' WHERE u.email='gerA@teste.invalid' AND r.page_key NOT IN ('schedules','whatsapp','market','leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) SELECT id,'captures',true FROM auth.users WHERE email IN ('corA@teste.invalid','corB@teste.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.management_teams (id, name, manager_broker_id, active) VALUES ('00000000-0000-4000-8000-0000000000e1','Eq A','00000000-0000-4000-8000-0000000000c1',true);
INSERT INTO public.management_team_members (team_id, broker_id) VALUES ('00000000-0000-4000-8000-0000000000e1','00000000-0000-4000-8000-0000000000c2');

SET LOCAL session_replication_role = replica;
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at, approval_status) VALUES
 ('00000000-0000-4000-8000-000000000f01','00000000-0000-4000-8000-0000000000c2','TST-1',500000,current_date,'pending'),
 ('00000000-0000-4000-8000-000000000f02','00000000-0000-4000-8000-0000000000c2','TST-2',500000,current_date,'approved'),
 ('00000000-0000-4000-8000-000000000f03','00000000-0000-4000-8000-0000000000c2','TST-3',500000,current_date,'rejected'),
 ('00000000-0000-4000-8000-000000000f04','00000000-0000-4000-8000-0000000000d2','TST-4',500000,current_date,'pending'),
 ('00000000-0000-4000-8000-000000000f05','00000000-0000-4000-8000-0000000000c2','TST-5',500000,current_date,'pending'),
 ('00000000-0000-4000-8000-000000000f06','00000000-0000-4000-8000-0000000000c2','TST-6',500000,current_date,'approved');
SET LOCAL session_replication_role = origin;

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect_error('corretor B NÃO exclui captação de outro corretor', 'SELECT public.delete_capture(''00000000-0000-4000-8000-000000000f01'')');
SELECT public.delete_capture('00000000-0000-4000-8000-000000000f04');
RESET ROLE;
SELECT pg_temp.expect('corretor B excluiu a própria captação pendente', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id = ''00000000-0000-4000-8000-000000000f04''') = 0);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect_error('corretor A NÃO exclui a própria captação APROVADA (já conta nos resultados)', 'SELECT public.delete_capture(''00000000-0000-4000-8000-000000000f02'')');
SELECT public.delete_capture('00000000-0000-4000-8000-000000000f03');
DELETE FROM public.property_captures WHERE id = '00000000-0000-4000-8000-000000000f01';
RESET ROLE;
SELECT pg_temp.expect('corretor A excluiu a recusada', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id = ''00000000-0000-4000-8000-000000000f03''') = 0);
SELECT pg_temp.expect('o DELETE direto do corretor não apagou nada', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id = ''00000000-0000-4000-8000-000000000f01''') = 1);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.expect_error('gerente NÃO exclui captação APROVADA da equipe', 'SELECT public.delete_capture(''00000000-0000-4000-8000-000000000f06'')');
SELECT public.delete_capture('00000000-0000-4000-8000-000000000f05', 'duplicada');
RESET ROLE;
SELECT pg_temp.expect('gerente excluiu a pendente da própria equipe', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id = ''00000000-0000-4000-8000-000000000f05''') = 0);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT public.delete_capture('00000000-0000-4000-8000-000000000f06', 'cadastrada por engano');
SELECT pg_temp.expect_error('captação inexistente', 'SELECT public.delete_capture(''00000000-0000-4000-8000-000000000f99'')');
RESET ROLE;
SELECT pg_temp.expect('gestor excluiu a aprovada', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id = ''00000000-0000-4000-8000-000000000f06''') = 0);

SELECT pg_temp.expect('a trilha registrou as 4 exclusões (corretor, corretor, gerente, gestor)', pg_temp.n('SELECT count(*) FROM public.capture_approval_audit WHERE event = ''deleted'' AND capture_id IN (''00000000-0000-4000-8000-000000000f03'',''00000000-0000-4000-8000-000000000f04'',''00000000-0000-4000-8000-000000000f05'',''00000000-0000-4000-8000-000000000f06'')') = 4);
SELECT pg_temp.expect('a trilha guarda o papel de quem excluiu', pg_temp.n('SELECT count(DISTINCT actor_role) FROM public.capture_approval_audit WHERE event = ''deleted'' AND capture_id IN (''00000000-0000-4000-8000-000000000f03'',''00000000-0000-4000-8000-000000000f04'',''00000000-0000-4000-8000-000000000f05'',''00000000-0000-4000-8000-000000000f06'')') = 3);
SELECT pg_temp.expect('sobraram só a pendente e a aprovada que não podiam ser excluídas', pg_temp.n('SELECT count(*) FROM public.property_captures WHERE id IN (''00000000-0000-4000-8000-000000000f01'',''00000000-0000-4000-8000-000000000f02'')') = 2);

SELECT 'DELETE CAPTURE OK' AS resultado;
ROLLBACK;
