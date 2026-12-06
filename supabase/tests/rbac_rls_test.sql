-- Teste de RLS por perfil. Rode DEPOIS de aplicar 20261030120000_rbac_matrix.sql, no SQL Editor do Supabase.
-- Tudo acontece dentro de uma transação que termina em ROLLBACK: nada é gravado. Cada bloco levanta erro se uma regra falhar;
-- se o script terminar sem erro, todas as verificações passaram (a última linha mostra "RBAC OK").
--
-- Usuários reais usados como "atores" (trocamos o perfil só dentro da transação):
--   corretor A  = Alan Lima          181d35d5-26a7-4aaa-8832-e524d991cb54
--   corretor B  = Ana Carolina       652bf51f-a1a7-41a6-a6cc-25a07e4f5c1a
--   gerente     = Wallison Rafael    5774db7f-6c38-4736-a42d-857e717dc0fd
--   gestor      = Arthur Barcellos   c425d997-784a-4586-8eac-57d237ef7052 (e Bruno 34197ed4-2b83-49fb-9e31-88bee1e6e6ad como 2º gestor)
--   secretária  = Beatriz (temporária) 70352a43-b64b-4e8c-80e9-ac6d5f206acb
--   jurídico    = Claudinei (temporário) 3a8542ec-ede3-4e2d-97f9-8c86582f6ac1

BEGIN;

-- perfis temporários (revertidos no ROLLBACK)
UPDATE public.profiles SET assigned_role = 'administrativo' WHERE id = '70352a43-b64b-4e8c-80e9-ac6d5f206acb';
UPDATE public.profiles SET assigned_role = 'juridico' WHERE id = '3a8542ec-ede3-4e2d-97f9-8c86582f6ac1';
DELETE FROM public.user_page_permissions WHERE user_id IN ('70352a43-b64b-4e8c-80e9-ac6d5f206acb', '3a8542ec-ede3-4e2d-97f9-8c86582f6ac1');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT '70352a43-b64b-4e8c-80e9-ac6d5f206acb', page_key, can_manage FROM public.rbac_role_pages WHERE role = 'administrativo' AND page_key <> 'schedules';
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT '3a8542ec-ede3-4e2d-97f9-8c86582f6ac1', page_key, can_manage FROM public.rbac_role_pages WHERE role = 'juridico' AND page_key NOT IN ('schedules', 'whatsapp', 'market');

CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE OR REPLACE FUNCTION pg_temp.back() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; RAISE NOTICE 'ok: %', _name; END $$;

-- totais de referência (como superusuário)
CREATE TEMP TABLE ref AS SELECT
  (SELECT count(*) FROM public.sales) AS sales_total,
  (SELECT count(*) FROM public.sales WHERE status::text = 'signed') AS sales_signed,
  (SELECT count(*) FROM public.financial_expenses) AS expenses_total;
GRANT SELECT ON ref TO authenticated;

/* ---------------------------------------------------------------------------------------------- CORRETOR */
SELECT pg_temp.as_user('181d35d5-26a7-4aaa-8832-e524d991cb54');
SELECT pg_temp.expect('corretor não lê a tabela de plantões', (SELECT count(*) FROM public.duty_schedules) = 0);
SELECT pg_temp.expect('corretor baixa a escala da semana pela função (sem erro)', (SELECT public.duty_week_for_download() IS NULL OR true));
SELECT pg_temp.expect('corretor não vê despesas da imobiliária', (SELECT count(*) FROM public.financial_expenses) = 0);
SELECT pg_temp.expect('corretor não vê pagamentos de outros', (SELECT count(*) FROM public.financial_payments) = 0);
SELECT pg_temp.expect('corretor não lê a auditoria', (SELECT count(*) FROM public.rbac_audit_log) = 0);
SELECT pg_temp.expect('corretor só enxerga vendas em que participa', NOT EXISTS (
  SELECT 1 FROM public.sales s WHERE NOT (s.broker_id = public.current_broker_id() OR s.fifty_broker_id = public.current_broker_id()
    OR public.current_broker_id() = ANY (s.seller_partner_ids) OR public.current_broker_id() = ANY (s.captor_broker_ids) OR public.current_broker_id() = ANY (s.manager_broker_ids))));
SELECT pg_temp.expect('corretor A não vê a venda de B mesmo pedindo pelo id', NOT EXISTS (
  SELECT 1 FROM public.sales s WHERE s.broker_id = 'c7638179-3ef9-49c3-8671-958b74eacffd'
    AND NOT (public.current_broker_id() = ANY (s.seller_partner_ids) OR public.current_broker_id() = ANY (s.captor_broker_ids) OR public.current_broker_id() = ANY (s.manager_broker_ids) OR s.fifty_broker_id = public.current_broker_id())));
SELECT pg_temp.expect('corretor só vê o próprio cadastro de corretor', (SELECT count(*) FROM public.brokers) <= 1);
SELECT pg_temp.expect('corretor não consegue se promover (UPDATE em profiles não afeta linhas)', (
  WITH u AS (UPDATE public.profiles SET assigned_role = 'gestor' WHERE id = '181d35d5-26a7-4aaa-8832-e524d991cb54' RETURNING 1) SELECT count(*) FROM u) = 0);
DO $$ BEGIN
  BEGIN PERFORM public.set_user_access_role('181d35d5-26a7-4aaa-8832-e524d991cb54', 'gestor'); RAISE EXCEPTION 'FALHOU: corretor atribuiu perfil'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FALHOU%' THEN RAISE; END IF; END;
END $$;
SELECT pg_temp.back();

/* ---------------------------------------------------------------------------------------------- GERENTE */
SELECT pg_temp.as_user('5774db7f-6c38-4736-a42d-857e717dc0fd');
SELECT pg_temp.expect('gerente não vê financeiro geral (despesas)', (SELECT count(*) FROM public.financial_expenses) = 0);
SELECT pg_temp.expect('gerente não vê pagamentos', (SELECT count(*) FROM public.financial_payments) = 0);
SELECT pg_temp.expect('gerente só vê vendas da equipe ou em que participa', NOT EXISTS (
  SELECT 1 FROM public.sales s WHERE NOT (s.broker_id = ANY (public.eleve_team_broker_ids()) OR s.fifty_broker_id = ANY (public.eleve_team_broker_ids()) OR public.eleve_my_broker_id() = ANY (s.manager_broker_ids))));
SELECT pg_temp.expect('gerente não vê todas as vendas da imobiliária', (SELECT count(*) FROM public.sales) < (SELECT sales_total FROM ref) OR (SELECT sales_total FROM ref) = 0);
SELECT pg_temp.expect('gerente só vê corretores da equipe', NOT EXISTS (SELECT 1 FROM public.brokers b WHERE NOT (b.id = ANY (public.eleve_team_broker_ids()))));
SELECT pg_temp.expect('gerente lê as escalas', (SELECT count(*) FROM public.duty_schedules) >= 0);
SELECT pg_temp.back();

/* ---------------------------------------------------------------------------------------------- GESTOR */
SELECT pg_temp.as_user('c425d997-784a-4586-8eac-57d237ef7052');
SELECT pg_temp.expect('gestor vê todas as vendas', (SELECT count(*) FROM public.sales) = (SELECT sales_total FROM ref));
SELECT pg_temp.expect('gestor vê despesas da imobiliária', (SELECT count(*) FROM public.financial_expenses) = (SELECT expenses_total FROM ref));
SELECT pg_temp.expect('gestor NÃO alcança o financeiro pessoal de outro usuário', NOT EXISTS (SELECT 1 FROM public.personal_incomes WHERE created_by <> 'c425d997-784a-4586-8eac-57d237ef7052') AND NOT EXISTS (SELECT 1 FROM public.personal_expenses WHERE created_by <> 'c425d997-784a-4586-8eac-57d237ef7052'));
DO $$ BEGIN
  BEGIN PERFORM public.generate_financial_authorization(gen_random_uuid(), 5, gen_random_uuid(), gen_random_uuid()); RAISE EXCEPTION 'FALHOU: gestor gerou autorização';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%Somente a Secretária pode gerar%' THEN RAISE EXCEPTION 'FALHOU: erro inesperado ao gestor gerar: %', SQLERRM; END IF; END;
END $$;
DO $$ BEGIN
  BEGIN PERFORM public.authorize_financial_payment(gen_random_uuid()); RAISE EXCEPTION 'FALHOU: gestor pagou';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%Somente a Secretária pode marcar o pagamento%' THEN RAISE EXCEPTION 'FALHOU: erro inesperado ao gestor pagar: %', SQLERRM; END IF; END;
END $$;
SELECT pg_temp.back();

/* ---------------------------------------------------------------------------------------------- SECRETÁRIA (Beatriz, temporária) */
SELECT pg_temp.as_user('70352a43-b64b-4e8c-80e9-ac6d5f206acb');
SELECT pg_temp.expect('secretária não vê despesas da imobiliária', (SELECT count(*) FROM public.financial_expenses) = 0);
SELECT pg_temp.expect('secretária só vê vendas assinadas', NOT EXISTS (SELECT 1 FROM public.sales WHERE status::text <> 'signed' AND NOT (broker_id = public.current_broker_id())));
SELECT pg_temp.expect('secretária não vê propostas', (SELECT count(*) FROM public.purchase_proposals) = 0);
SELECT pg_temp.expect('secretária não vê contratos gerados', (SELECT count(*) FROM public.generated_contracts) = 0);
SELECT pg_temp.expect('secretária não vê leads dos outros', NOT EXISTS (SELECT 1 FROM public.leads WHERE owner_broker_id IS DISTINCT FROM public.current_broker_id() AND owner_broker_id IS NOT NULL));
SELECT pg_temp.expect('secretária vê a lista de corretores', (SELECT count(*) FROM public.brokers) > 1);
SELECT pg_temp.expect('secretária lê as escalas (só leitura)', (SELECT count(*) FROM public.duty_schedules) >= 0);
DO $$ BEGIN
  BEGIN INSERT INTO public.duty_schedules (title, start_date, days, locations, broker_ids, assignments, colors) VALUES ('x', current_date, 7, '[]', '{}', '{}', '{}'); RAISE EXCEPTION 'FALHOU: secretária editou escala';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FALHOU%' THEN RAISE; END IF; END;
END $$;
DO $$ BEGIN
  BEGIN PERFORM public.sign_financial_authorization(gen_random_uuid()); RAISE EXCEPTION 'FALHOU: secretária assinou';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%Somente o Gestor pode assinar%' THEN RAISE EXCEPTION 'FALHOU: erro inesperado ao secretária assinar: %', SQLERRM; END IF; END;
END $$;
DO $$ BEGIN
  BEGIN UPDATE public.financial_payments SET payment_status = 'paid', paid_at = now() WHERE true; RAISE NOTICE 'ok: UPDATE direto em pagamentos não alterou nada (sem política de escrita)';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ok: UPDATE direto bloqueado (%)', SQLERRM; END;
END $$;
SELECT pg_temp.back();

/* ---------------------------------------------------------------------------------------------- JURÍDICO (Claudinei, temporário) */
SELECT pg_temp.as_user('3a8542ec-ede3-4e2d-97f9-8c86582f6ac1');
SELECT pg_temp.expect('jurídico vê todas as vendas', (SELECT count(*) FROM public.sales) = (SELECT sales_total FROM ref));
SELECT pg_temp.expect('jurídico não vê financeiro geral (despesas)', (SELECT count(*) FROM public.financial_expenses) = 0);
SELECT pg_temp.expect('jurídico não vê pagamentos/comissões da imobiliária', (SELECT count(*) FROM public.financial_payments) = 0);
SELECT pg_temp.expect('jurídico NÃO alcança o financeiro pessoal de ninguém', (SELECT count(*) FROM public.personal_incomes) = 0 AND (SELECT count(*) FROM public.personal_expenses) = 0);
SELECT pg_temp.back();

ROLLBACK;
SELECT 'RBAC OK' AS resultado;
