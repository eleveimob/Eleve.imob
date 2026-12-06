-- Endurecimento do livro financeiro (20261118220857_finance_ledger_hardening.sql): chaves estrangeiras só do mesmo dono, limites de tamanho, coerência pago × data, sem TRUNCATE para a API.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN 'sem erro'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','a@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','b@teste.invalid');
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor' WHERE id IN ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
INSERT INTO public.finance_credit_cards (id, name, closing_day, due_day) VALUES ('00000000-0000-4000-8000-0000000000c2','Cartão B',5,12);
INSERT INTO public.finance_import_batches (id, file_hash, file_name) VALUES ('00000000-0000-4000-8000-0000000000b2','hb','b.csv');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
INSERT INTO public.finance_credit_cards (id, name, closing_day, due_day) VALUES ('00000000-0000-4000-8000-0000000000c1','Cartão A',5,12);
SELECT pg_temp.expect('A não aponta despesa para o cartão de B', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, card_id) values ('2026-11-11','other','x',1,'00000000-0000-4000-8000-0000000000c2')$q$)='42501');
SELECT pg_temp.expect('A não usa o lote de B', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, import_batch_id) values ('2026-11-11','other','x',1,'00000000-0000-4000-8000-0000000000b2')$q$)='42501');
SELECT pg_temp.expect('A usa o próprio cartão normalmente', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, card_id) values ('2026-11-11','other','x',1,'00000000-0000-4000-8000-0000000000c1')$q$)='sem erro');
SELECT pg_temp.expect('descrição de 1 MB e pendente com data de pagamento são recusados', pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount) values ('2026-11-11','other',repeat('x',1000000),1)$q$)='23514' AND pg_temp.err($q$insert into public.personal_expenses (expense_date, category, description, amount, status, paid_date) values ('2026-11-11','other','x',1,'pending','2026-11-11')$q$)='23514');
SELECT pg_temp.expect('A não liga conciliação a lote de B', pg_temp.err($q$insert into public.finance_reconciliation_items (statement_date, description, amount, import_batch_id) values ('2026-11-11','x',1,'00000000-0000-4000-8000-0000000000b2')$q$)='42501');
RESET ROLE;
SELECT pg_temp.expect('TRUNCATE revogado para a API', NOT has_table_privilege('authenticated','public.personal_expenses','TRUNCATE') AND NOT has_table_privilege('authenticated','public.finance_credit_cards','TRUNCATE'));
SELECT 'ENDURECIMENTO OK' AS resultado;
ROLLBACK;
