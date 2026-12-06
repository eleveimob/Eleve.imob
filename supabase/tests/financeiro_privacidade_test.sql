-- Privacidade do financeiro por cargo (20261118165236_finance_controls.sql + RLS existente de personal_*, financial_*).
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK. Cada cargo tenta ler/escrever o financeiro de outra pessoa.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_anon() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; END $$;
CREATE FUNCTION pg_temp.n(_sql text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN 'sem erro'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000f0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000f1','authenticated','authenticated','ger@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000f2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000f3','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000f4','authenticated','authenticated','sec@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger Teste',true),('00000000-0000-4000-8000-0000000000c2','Cor A Teste',true),('00000000-0000-4000-8000-0000000000c3','Cor B Teste',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gestor' WHERE id='00000000-0000-4000-8000-0000000000f0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000f1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000f2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c3' WHERE id='00000000-0000-4000-8000-0000000000f3';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='administrativo' WHERE id='00000000-0000-4000-8000-0000000000f4';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000f0','admin');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role = 'corretor' WHERE u.email IN ('corA@teste.invalid','corB@teste.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) VALUES ('00000000-0000-4000-8000-0000000000f4','financial',true) ON CONFLICT DO NOTHING;

-- Dados do corretor A (despesa, receita, orçamento, meta, configuração).
SET LOCAL session_replication_role = replica;
INSERT INTO public.personal_expenses (id, expense_date, category, description, amount, created_by) VALUES ('00000000-0000-4000-8000-000000000e01', current_date, 'other', 'gasto do A', 10, '00000000-0000-4000-8000-0000000000f2');
INSERT INTO public.personal_incomes (id, income_date, category, description, amount, created_by) SELECT '00000000-0000-4000-8000-000000000e02', current_date, c.category, 'receita do A', 20, '00000000-0000-4000-8000-0000000000f2' FROM (SELECT category FROM public.personal_incomes LIMIT 1) c;
INSERT INTO public.finance_budgets (user_id, category, monthly_limit) VALUES ('00000000-0000-4000-8000-0000000000f2','dining',500);
INSERT INTO public.finance_goals (user_id, kind, target) VALUES ('00000000-0000-4000-8000-0000000000f2','savings',1000);
INSERT INTO public.finance_settings (user_id, tax_reserve_pct) VALUES ('00000000-0000-4000-8000-0000000000f2',6);
SET LOCAL session_replication_role = origin;

-- O dono vê o próprio.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f2');
SELECT pg_temp.expect('A vê o próprio orçamento, meta, configuração e despesa', pg_temp.n($q$select count(*) from public.finance_budgets$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_goals$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_settings$q$)=1 AND pg_temp.n($q$select count(*) from public.personal_expenses where id='00000000-0000-4000-8000-000000000e01'$q$)=1);
SELECT pg_temp.expect('A não cria orçamento no nome de outro', pg_temp.err($q$insert into public.finance_budgets (user_id, category, monthly_limit) values ('00000000-0000-4000-8000-0000000000f3','dining',1)$q$) = '42501');
SELECT pg_temp.expect('limites inválidos são recusados (zero, negativo, percentual > 100)', pg_temp.err($q$insert into public.finance_budgets (category, monthly_limit) values ('energy',0)$q$) = '23514' AND pg_temp.err($q$update public.finance_settings set tax_reserve_pct = 101$q$) = '23514');

-- Cada cargo que NÃO é o dono: zero linhas e nenhuma escrita.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f3');
SELECT pg_temp.expect('corretor B não vê nada do A', pg_temp.n($q$select count(*) from public.finance_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_goals$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_settings$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_incomes$q$)=0);
SELECT pg_temp.expect('corretor B não altera nem apaga o do A', pg_temp.n($q$with u as (update public.finance_budgets set monthly_limit=1 returning 1) select count(*) from u$q$)=0 AND pg_temp.n($q$with d as (delete from public.personal_expenses where id='00000000-0000-4000-8000-000000000e01' returning 1) select count(*) from d$q$)=0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f1');
SELECT pg_temp.expect('gerente não vê financeiro pessoal nem controles do A', pg_temp.n($q$select count(*) from public.finance_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_goals$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_settings$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_incomes$q$)=0);
SELECT pg_temp.expect('gerente não lê pagamentos nem despesas da empresa', pg_temp.n($q$select count(*) from public.financial_payments$q$)=0 AND pg_temp.n($q$select count(*) from public.financial_expenses$q$)=0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f4');
SELECT pg_temp.expect('secretária não vê financeiro pessoal nem controles', pg_temp.n($q$select count(*) from public.finance_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_incomes$q$)=0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f0');
SELECT pg_temp.expect('gestor (modo comum) também não vê o financeiro pessoal e os controles do A', pg_temp.n($q$select count(*) from public.finance_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_goals$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_incomes$q$)=0);
SELECT pg_temp.as_anon();
SELECT pg_temp.expect('anônimo não lê nada', pg_temp.err($q$select count(*) from public.finance_budgets$q$)='42501' AND pg_temp.err($q$select count(*) from public.personal_expenses$q$)='42501' AND pg_temp.err($q$select count(*) from public.finance_settings$q$)='42501');

-- Comprovantes: bucket privado e política por pasta do dono.
RESET ROLE;
SELECT pg_temp.expect('bucket de comprovantes é privado e limitado', (SELECT NOT public AND file_size_limit = 10485760 FROM storage.buckets WHERE id='finance-receipts'));
SELECT pg_temp.expect('política de pasta: só o dono lê/grava/apaga no bucket', (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'finance_receipts_%_own') = 3);
SELECT 'FINANCEIRO PRIVACIDADE OK' AS resultado;
ROLLBACK;
