-- Privacidade dos leads (20261118100000_leads_somente_do_dono.sql): só o corretor que adicionou vê o lead; gestor só vê lead SEM DONO; gerente não vê nenhum;
-- o resumo de leads continua com os números de todos para o gestor. Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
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
CREATE FUNCTION pg_temp.n(_sql text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','ger@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b3','authenticated','authenticated','fifty@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger',true),('00000000-0000-4000-8000-0000000000c2','Cor A Teste',true),
 ('00000000-0000-4000-8000-0000000000d2','Cor B',true),('00000000-0000-4000-8000-0000000000d3','Cor Fifty',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gestor' WHERE id='00000000-0000-4000-8000-0000000000a0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d2' WHERE id='00000000-0000-4000-8000-0000000000b2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d3' WHERE id='00000000-0000-4000-8000-0000000000b3';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000a0','admin');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role = 'corretor' WHERE u.email IN ('corA@teste.invalid','corB@teste.invalid','fifty@teste.invalid') ON CONFLICT DO NOTHING;

SET LOCAL session_replication_role = replica;
INSERT INTO public.leads (id, name, phone, source, stage, owner_broker_id, fifty_broker_ids) VALUES
 ('00000000-0000-4000-8000-000000000a01','L1 do A','12900000001','manual','new','00000000-0000-4000-8000-0000000000c2','{}'),
 ('00000000-0000-4000-8000-000000000a02','L2 do B','12900000002','manual','new','00000000-0000-4000-8000-0000000000d2','{}'),
 ('00000000-0000-4000-8000-000000000a03','L3 sem dono','12900000003','manual','new',NULL,'{}'),
 ('00000000-0000-4000-8000-000000000a04','L4 do A com Fifty','12900000004','manual','new','00000000-0000-4000-8000-0000000000c2','{00000000-0000-4000-8000-0000000000d3}');
INSERT INTO public.lead_activities (lead_id, kind, body, actor) VALUES ('00000000-0000-4000-8000-000000000a01','note','Anotação do A',NULL);
SET LOCAL session_replication_role = origin;

-- ---- Gestor: só o lead sem dono
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT pg_temp.expect('gestor vê o lead sem dono', pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000a03'$q$) = 1);
SELECT pg_temp.expect('gestor NÃO vê lead de corretor (L1, L2, L4)', pg_temp.n($q$select count(*) from public.leads where id in ('00000000-0000-4000-8000-000000000a01','00000000-0000-4000-8000-000000000a02','00000000-0000-4000-8000-000000000a04')$q$) = 0);
SELECT pg_temp.expect('gestor NÃO vê a atividade do lead do corretor', pg_temp.n($q$select count(*) from public.lead_activities where lead_id='00000000-0000-4000-8000-000000000a01'$q$) = 0);
SELECT pg_temp.expect('gestor não altera lead de corretor', pg_temp.n($q$with u as (update public.leads set notes='x' where id='00000000-0000-4000-8000-000000000a01' returning 1) select count(*) from u$q$) = 0);
SELECT pg_temp.expect('gestor não apaga lead de corretor', pg_temp.n($q$with d as (delete from public.leads where id='00000000-0000-4000-8000-000000000a01' returning 1) select count(*) from d$q$) = 0);
SELECT pg_temp.expect_error('gestor não cria lead já com dono', $q$insert into public.leads (name, source, owner_broker_id) values ('X','manual','00000000-0000-4000-8000-0000000000c2')$q$);
SELECT pg_temp.expect('resumo de leads do gestor conta TODOS (números)', pg_temp.n($q$select (public.lead_dashboard((now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, null, 'day', now()) -> 'metrics' ->> 'total')::bigint$q$) >= 4);

-- ---- Corretor A: os dele (e o Fifty que ele escolheu), nada dos outros
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('corretor A vê L1 e L4', pg_temp.n($q$select count(*) from public.leads where id in ('00000000-0000-4000-8000-000000000a01','00000000-0000-4000-8000-000000000a04')$q$) = 2);
SELECT pg_temp.expect('corretor A NÃO vê L2 (do B) nem L3 (sem dono)', pg_temp.n($q$select count(*) from public.leads where id in ('00000000-0000-4000-8000-000000000a02','00000000-0000-4000-8000-000000000a03')$q$) = 0);
SELECT pg_temp.expect('corretor A vê a atividade do próprio lead', pg_temp.n($q$select count(*) from public.lead_activities where lead_id='00000000-0000-4000-8000-000000000a01'$q$) = 1);
SELECT pg_temp.expect('resumo do corretor A conta só os dele', pg_temp.n($q$select (public.lead_dashboard((now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, null, 'day', now()) -> 'metrics' ->> 'total')::bigint$q$) = 2);

-- ---- Corretor B e parceiro Fifty
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect('corretor B vê só L2', pg_temp.n($q$select count(*) from public.leads where id::text like '00000000-0000-4000-8000-000000000a0%'$q$) = 1);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b3');
SELECT pg_temp.expect('parceiro Fifty vê só L4', pg_temp.n($q$select count(*) from public.leads where id::text like '00000000-0000-4000-8000-000000000a0%'$q$) = 1);

-- ---- Gerente: nenhum lead
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.expect('gerente não vê lead nenhum', pg_temp.n($q$select count(*) from public.leads where id::text like '00000000-0000-4000-8000-000000000a0%'$q$) = 0);

-- ---- Direcionar: o gestor passa o lead sem dono ao corretor A e perde a visão dele
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT pg_temp.expect('gestor direciona o lead sem dono', public.assign_leads(ARRAY['00000000-0000-4000-8000-000000000a03']::uuid[], '00000000-0000-4000-8000-0000000000c2') = 1);
SELECT pg_temp.expect('depois de direcionado o gestor não vê mais o lead', pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000a03'$q$) = 0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('o corretor A passa a ver o lead direcionado', pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000a03'$q$) = 1);
SELECT 'todos os testes passaram' AS resultado;
ROLLBACK;
