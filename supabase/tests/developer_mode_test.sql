-- Modo desenvolvedor (20261118160341_developer_mode_off_is_broker.sql): desligado = corretor comum; ligado = acesso integral. Contas FICTÍCIAS, termina em ROLLBACK.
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

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000d0','authenticated','authenticated','dev@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d1','authenticated','authenticated','outro@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d2','authenticated','authenticated','semdev@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000e0','Dev Teste',true),('00000000-0000-4000-8000-0000000000e1','Outro Teste',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gestor', broker_id='00000000-0000-4000-8000-0000000000e0' WHERE id='00000000-0000-4000-8000-0000000000d0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000e1' WHERE id='00000000-0000-4000-8000-0000000000d1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor' WHERE id='00000000-0000-4000-8000-0000000000d2';
-- A conta de desenvolvedor de base gestora, com TODAS as páginas gravadas, como a real.
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000d0','admin');
INSERT INTO public.developer_access (user_id, base_admin, mode_on) VALUES ('00000000-0000-4000-8000-0000000000d0', true, true);
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT '00000000-0000-4000-8000-0000000000d0', page_key, true FROM (VALUES ('attendance'),('backups'),('brokers'),('captures'),('contracts'),('dashboard'),('documents'),('financial'),('goals'),('institutional'),('opportunities'),('property_description'),('property_search'),('proposals'),('sales'),('sales_results'),('useful_links'),('watermark')) v(page_key);

SET LOCAL session_replication_role = replica;
INSERT INTO public.leads (id, name, phone, source, stage, owner_broker_id) VALUES
 ('00000000-0000-4000-8000-000000000f01','Lead do Dev','12900000011','manual','new','00000000-0000-4000-8000-0000000000e0'),
 ('00000000-0000-4000-8000-000000000f02','Lead do Outro','12900000012','manual','new','00000000-0000-4000-8000-0000000000e1');
INSERT INTO public.personal_expenses (id, expense_date, category, description, amount, created_by) VALUES
 ('00000000-0000-4000-8000-000000000f11', current_date, 'other', 'despesa do outro', 10, '00000000-0000-4000-8000-0000000000d1');
SET LOCAL session_replication_role = origin;

-- LIGADO (estado de partida): acesso integral, inclusive o que a limpeza de 12/11 tinha tirado.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d0');
SELECT pg_temp.expect('ligado: gestor e admin', public.is_admin() AND public.eleve_role() = 'gestor');
SELECT pg_temp.expect('ligado: vê o lead de outro corretor', pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000f02'$q$) = 1);
SELECT pg_temp.expect('ligado: vê o financeiro pessoal de outro', pg_temp.n($q$select count(*) from public.personal_expenses where id='00000000-0000-4000-8000-000000000f11'$q$) = 1);
SELECT pg_temp.expect('ligado: acessa a página backups', public.has_page_access('backups'));

-- DESLIGAR: vira corretor comum, na hora.
SELECT set_config('app.t', public.set_developer_mode(false)::text, true);
SELECT pg_temp.expect('desligado: não é admin', NOT public.is_admin());
SELECT pg_temp.expect('desligado: papel efetivo corretor', public.eleve_role() = 'corretor');
SELECT pg_temp.expect('desligado: sem página backups/brokers/contracts', NOT public.has_page_access('backups') AND NOT public.has_page_access('brokers') AND NOT public.has_page_access('contracts'));
SELECT pg_temp.expect('desligado: páginas padrão de corretor continuam', public.has_page_access('sales') AND public.has_page_access('captures', true) AND NOT public.has_page_access('dashboard', true));
SELECT pg_temp.expect('desligado: lista de páginas é a do corretor', (SELECT count(*) FROM public.my_page_permissions()) = 12 AND NOT EXISTS (SELECT 1 FROM public.my_page_permissions() WHERE page_key IN ('backups','brokers','contracts','institutional','useful_links','watermark')));
SELECT pg_temp.expect('desligado: só o próprio lead', pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000f01'$q$) = 1 AND pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000f02'$q$) = 0);
SELECT pg_temp.expect('desligado: não vê o financeiro pessoal de outro', pg_temp.n($q$select count(*) from public.personal_expenses where id='00000000-0000-4000-8000-000000000f11'$q$) = 0);
SELECT pg_temp.expect('desligado: não vê perfis de outros', pg_temp.n($q$select count(*) from public.profiles where id<>auth.uid()$q$) = 0);
SELECT pg_temp.expect('desligado: não enxerga pagamentos nem backups', pg_temp.n($q$select count(*) from public.financial_payments$q$) = 0 AND pg_temp.n($q$select count(*) from public.system_backups$q$) = 0);
SELECT pg_temp.expect('desligado: o cadastro de corretor vale para captações próprias', public.eleve_approved_broker_id() = '00000000-0000-4000-8000-0000000000e0');

-- RELIGAR: acesso integral de volta; desligar de novo derruba na hora.
SELECT set_config('app.t', public.set_developer_mode(true)::text, true);
SELECT pg_temp.expect('religado: admin e vê tudo de novo', public.is_admin() AND pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000f02'$q$) = 1);
SELECT set_config('app.t', public.set_developer_mode(false)::text, true);
SELECT pg_temp.expect('desligado de novo: imediatamente sem acesso', NOT public.is_admin() AND pg_temp.n($q$select count(*) from public.leads where id='00000000-0000-4000-8000-000000000f02'$q$) = 0);

-- Conta comum não liga o modo nem escreve direto na tabela de desenvolvedores.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d2');
DO $$ BEGIN
  BEGIN PERFORM public.set_developer_mode(true); RAISE EXCEPTION 'FALHOU: conta comum ligou o modo';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FALHOU%' THEN RAISE; END IF; END;
END $$;
DO $$ BEGIN
  BEGIN UPDATE public.developer_access SET mode_on = true WHERE user_id = '00000000-0000-4000-8000-0000000000d0';
    IF FOUND THEN RAISE EXCEPTION 'FALHOU: escreveu direto em developer_access'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT 'todos os testes passaram' AS resultado;
ROLLBACK;
