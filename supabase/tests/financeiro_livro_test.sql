-- Livro financeiro pessoal (20261118214707_finance_ledger_import.sql): RLS por dono nas tabelas novas, hash de importação único por dono, restrições.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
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
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','a@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','b@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a3','authenticated','authenticated','ger@teste.invalid');
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor' WHERE id IN ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-0000000000a2');
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente' WHERE id='00000000-0000-4000-8000-0000000000a3';

-- A cria tudo dele.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
INSERT INTO public.finance_credit_cards (name, closing_day, due_day, card_limit) VALUES ('Cartão A', 10, 17, 5000);
INSERT INTO public.finance_recurring (kind, title, amount, category, day_of_month, start_date) VALUES ('expense', 'Internet', 120, 'internet_phone', 5, '2026-01-05');
INSERT INTO public.finance_category_budgets (category, month, limit_amount) VALUES ('dining', '2026-11-01', 800);
INSERT INTO public.finance_import_batches (file_hash, file_name, row_count) VALUES ('hash-a', 'extrato.csv', 3);
INSERT INTO public.finance_duplicate_dismissals (pair_key) VALUES ('a|b');
INSERT INTO public.finance_reconciliation_items (statement_date, description, amount) VALUES ('2026-11-10', 'PADARIA', 12.5);
INSERT INTO public.personal_expenses (id, expense_date, category, description, amount, due_date, paid_date, status, import_hash) VALUES ('00000000-0000-4000-8000-000000000e01','2026-11-10','other','Padaria',12.5,'2026-11-10','2026-11-10','paid','h1');
SELECT pg_temp.expect('A vê as próprias linhas em todas as tabelas novas', pg_temp.n($q$select count(*) from public.finance_credit_cards$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_recurring$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_category_budgets$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_import_batches$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_duplicate_dismissals$q$)=1 AND pg_temp.n($q$select count(*) from public.finance_reconciliation_items$q$)=1);
SELECT pg_temp.expect('mesmo hash de importação do mesmo dono é recusado (23505)', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, import_hash) values ('2026-11-11','other','Outra',1,'h1')$q$)='23505');
SELECT pg_temp.expect('mesmo arquivo importado duas vezes é recusado (23505)', pg_temp.err($q$insert into public.finance_import_batches (file_hash, file_name) values ('hash-a','extrato.csv')$q$)='23505');
SELECT pg_temp.expect('orçamento só no dia 1 do mês e limite positivo', pg_temp.err($q$insert into public.finance_category_budgets (category, month, limit_amount) values ('energy','2026-11-15',10)$q$)='23514' AND pg_temp.err($q$insert into public.finance_category_budgets (category, month, limit_amount) values ('energy','2026-11-01',0)$q$)='23514');
SELECT pg_temp.expect('parcela inválida e status inválido são recusados', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, installment_no, installment_total) values ('2026-11-11','other','x',1,5,3)$q$)='23514' AND pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, status) values ('2026-11-11','other','x',1,'atrasado')$q$)='23514');
SELECT pg_temp.expect('A não grava no nome de B', pg_temp.err($q$insert into public.finance_credit_cards (user_id, name, closing_day, due_day) values ('00000000-0000-4000-8000-0000000000a2','Falso',1,2)$q$)='42501');

-- B pode usar o mesmo hash (é outro dono) e não vê nada do A.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('B não vê nada do A', pg_temp.n($q$select count(*) from public.finance_credit_cards$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_recurring$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_category_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_import_batches$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_duplicate_dismissals$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_reconciliation_items$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0);
SELECT pg_temp.expect('B importa o mesmo arquivo e o mesmo hash sem conflito com o A', pg_temp.err($q$insert into public.finance_import_batches (file_hash, file_name) values ('hash-a','extrato.csv')$q$)='sem erro' AND pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, import_hash) values ('2026-11-11','other','Outra',1,'h1')$q$)='sem erro');
SELECT pg_temp.expect('B não altera nem apaga o do A', pg_temp.n($q$with u as (update public.finance_credit_cards set name='x' returning 1) select count(*) from u$q$)=0 AND pg_temp.n($q$with d as (delete from public.finance_recurring returning 1) select count(*) from d$q$)=0);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.expect('gerente não vê o financeiro dos corretores', pg_temp.n($q$select count(*) from public.finance_credit_cards$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_recurring$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_category_budgets$q$)=0 AND pg_temp.n($q$select count(*) from public.finance_reconciliation_items$q$)=0 AND pg_temp.n($q$select count(*) from public.personal_expenses$q$)=0);
SELECT pg_temp.as_anon();
SELECT pg_temp.expect('anônimo não lê nada', pg_temp.err($q$select count(*) from public.finance_credit_cards$q$)='42501' AND pg_temp.err($q$select count(*) from public.finance_import_batches$q$)='42501' AND pg_temp.err($q$select count(*) from public.finance_reconciliation_items$q$)='42501');
SELECT 'LIVRO FINANCEIRO OK' AS resultado;
ROLLBACK;
