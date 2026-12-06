-- Seed FICTÍCIO dos 5 perfis, para os testes de privacidade e de equipe. Não grava nada de verdade: use dentro de uma transação que termina em ROLLBACK.
-- Uso: abrir a transação (BEGIN), rodar este arquivo e em seguida o teste; terminar com ROLLBACK. Os testes *_rls_test.sql já trazem este bloco no começo.
--
-- Atores: gestor, secretária, jurídico; equipe A (gerente A, corretores A1 e A2); equipe B (gerente B, corretores B1 e B2).
-- Dados: um lead (com atividade, documento, conversa de WhatsApp e mensagem) para cada corretor, perfil de estilo, financeiro pessoal e fila de distribuição.

CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.back() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'RESET ROLE'; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; RAISE NOTICE 'ok: %', _name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(_name text, _sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ok: % (%)', _name, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FALHOU: % deveria ter sido recusado', _name;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.affected(_sql text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
INSERT INTO ids VALUES
  ('u_gestor', '00000000-0000-4000-8000-0000000000a0'), ('u_secr', '00000000-0000-4000-8000-0000000000a9'), ('u_jur', '00000000-0000-4000-8000-0000000000a8'),
  ('u_gerA', '00000000-0000-4000-8000-0000000000a1'), ('u_gerB', '00000000-0000-4000-8000-0000000000b1'),
  ('u_corA1', '00000000-0000-4000-8000-0000000000a2'), ('u_corA2', '00000000-0000-4000-8000-0000000000a3'),
  ('u_corB1', '00000000-0000-4000-8000-0000000000b2'), ('u_corB2', '00000000-0000-4000-8000-0000000000b3'),
  ('u_dev', '00000000-0000-4000-8000-0000000000a7'),
  ('b_gerA', '00000000-0000-4000-8000-0000000000c1'), ('b_gerB', '00000000-0000-4000-8000-0000000000d1'),
  ('b_corA1', '00000000-0000-4000-8000-0000000000c2'), ('b_corA2', '00000000-0000-4000-8000-0000000000c3'),
  ('b_corB1', '00000000-0000-4000-8000-0000000000d2'), ('b_corB2', '00000000-0000-4000-8000-0000000000d3'),
  ('t_A', '00000000-0000-4000-8000-0000000000e1'), ('t_B', '00000000-0000-4000-8000-0000000000e2'),
  ('l_A1', '00000000-0000-4000-8000-0000000000f2'), ('l_A2', '00000000-0000-4000-8000-0000000000f3'),
  ('l_B1', '00000000-0000-4000-8000-0000000000f4'), ('l_B2', '00000000-0000-4000-8000-0000000000f5'),
  ('c_A1', '00000000-0000-4000-8000-000000000012'), ('c_B1', '00000000-0000-4000-8000-000000000014');
GRANT SELECT ON ids TO authenticated;
CREATE FUNCTION pg_temp.id(_k text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT v FROM ids WHERE k = _k $$;

INSERT INTO auth.users (id, aud, role, email)
  SELECT v, 'authenticated', 'authenticated', k || '@teste.invalid' FROM ids WHERE left(k, 2) = 'u_';
INSERT INTO public.brokers (id, name, active) VALUES
  (pg_temp.id('b_gerA'), 'Gerente Teste A', true), (pg_temp.id('b_gerB'), 'Gerente Teste B', true),
  (pg_temp.id('b_corA1'), 'Corretor Teste A1', true), (pg_temp.id('b_corA2'), 'Corretor Teste A2', true),
  (pg_temp.id('b_corB1'), 'Corretor Teste B1', true), (pg_temp.id('b_corB2'), 'Corretor Teste B2', true);
INSERT INTO public.profiles (id) SELECT v FROM ids WHERE left(k, 2) = 'u_' ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor' WHERE id = pg_temp.id('u_gestor');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'administrativo' WHERE id = pg_temp.id('u_secr');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'juridico' WHERE id = pg_temp.id('u_jur');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor' WHERE id = pg_temp.id('u_dev');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'gerente', broker_id = pg_temp.id('b_gerA') WHERE id = pg_temp.id('u_gerA');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'gerente', broker_id = pg_temp.id('b_gerB') WHERE id = pg_temp.id('u_gerB');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corA1') WHERE id = pg_temp.id('u_corA1');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corA2') WHERE id = pg_temp.id('u_corA2');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corB1') WHERE id = pg_temp.id('u_corB1');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corB2') WHERE id = pg_temp.id('u_corB2');
INSERT INTO public.user_roles (user_id, role) VALUES (pg_temp.id('u_gestor'), 'admin');
INSERT INTO public.developer_access (user_id, mode_on, base_admin) VALUES (pg_temp.id('u_dev'), true, false);

-- permissões de página como o sistema entrega a cada perfil (a matriz do banco, sem as páginas só da matriz)
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.v, r.page_key, r.can_manage FROM ids u JOIN public.rbac_role_pages r ON r.role = 'gerente' WHERE u.k IN ('u_gerA', 'u_gerB') AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads')
  ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT pg_temp.id('u_secr'), r.page_key, r.can_manage FROM public.rbac_role_pages r WHERE r.role = 'administrativo' AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT pg_temp.id('u_jur'), r.page_key, r.can_manage FROM public.rbac_role_pages r WHERE r.role = 'juridico' AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT v, 'dashboard', false FROM ids WHERE k IN ('u_corA1', 'u_corA2', 'u_corB1', 'u_corB2') ON CONFLICT DO NOTHING;

INSERT INTO public.management_teams (id, name, manager_broker_id, active) VALUES
  (pg_temp.id('t_A'), 'Equipe Teste A', pg_temp.id('b_gerA'), true), (pg_temp.id('t_B'), 'Equipe Teste B', pg_temp.id('b_gerB'), true);
INSERT INTO public.management_team_members (team_id, broker_id) VALUES
  (pg_temp.id('t_A'), pg_temp.id('b_corA1')), (pg_temp.id('t_A'), pg_temp.id('b_corA2')),
  (pg_temp.id('t_B'), pg_temp.id('b_corB1')), (pg_temp.id('t_B'), pg_temp.id('b_corB2'));

-- um lead por corretor, com tudo o que pertence a ele
INSERT INTO public.leads (id, name, phone, owner_broker_id, stage) VALUES
  (pg_temp.id('l_A1'), 'Lead Teste A1', '11900000001', pg_temp.id('b_corA1'), 'new'), (pg_temp.id('l_A2'), 'Lead Teste A2', '11900000002', pg_temp.id('b_corA2'), 'new'),
  (pg_temp.id('l_B1'), 'Lead Teste B1', '11900000003', pg_temp.id('b_corB1'), 'new'), (pg_temp.id('l_B2'), 'Lead Teste B2', '11900000004', pg_temp.id('b_corB2'), 'new');
INSERT INTO public.lead_activities (lead_id, kind, body) SELECT v, 'note', 'Anotação do lead ' || k FROM ids WHERE left(k, 2) = 'l_';
-- arquivos do bucket de documentos de lead (pasta = conta dona / lead); precisam existir antes do registro em lead_documents
INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
  SELECT 'lead-documents', o.u::text || '/' || l.v::text || '/rg.pdf', o.u, o.u::text
  FROM ids l JOIN (VALUES ('l_A1', pg_temp.id('u_corA1')), ('l_A2', pg_temp.id('u_corA2')), ('l_B1', pg_temp.id('u_corB1')), ('l_B2', pg_temp.id('u_corB2'))) AS o(k, u) ON o.k = l.k;
-- o gatilho de upload exige a sessão do próprio dono; no seed (sem sessão) ele é pulado de propósito
SET LOCAL session_replication_role = replica;
INSERT INTO public.lead_documents (lead_id, kind, storage_path, file_name, uploaded_by)
  SELECT v, 'proposal', (CASE k WHEN 'l_A1' THEN pg_temp.id('u_corA1') WHEN 'l_A2' THEN pg_temp.id('u_corA2') WHEN 'l_B1' THEN pg_temp.id('u_corB1') ELSE pg_temp.id('u_corB2') END)::text || '/' || v::text || '/rg.pdf', 'rg.pdf',
  (CASE k WHEN 'l_A1' THEN pg_temp.id('u_corA1') WHEN 'l_A2' THEN pg_temp.id('u_corA2') WHEN 'l_B1' THEN pg_temp.id('u_corB1') ELSE pg_temp.id('u_corB2') END)
  FROM ids WHERE left(k, 2) = 'l_';
SET LOCAL session_replication_role = origin;
INSERT INTO public.whatsapp_conversations (id, phone, contact_name, status, lead_id) VALUES
  (pg_temp.id('c_A1'), '5511900000001', 'Contato Teste A1', 'bot', pg_temp.id('l_A1')), (pg_temp.id('c_B1'), '5511900000003', 'Contato Teste B1', 'bot', pg_temp.id('l_B1'));
INSERT INTO public.whatsapp_messages (conversation_id, direction, author, body) VALUES
  (pg_temp.id('c_A1'), 'in', 'customer', 'Mensagem de teste A1'), (pg_temp.id('c_B1'), 'in', 'customer', 'Mensagem de teste B1');
INSERT INTO public.broker_style_profiles (broker_id, metrics, samples, messages, conversations) VALUES
  (pg_temp.id('b_corA1'), '{}'::jsonb, ARRAY['exemplo A1'], 1, 1), (pg_temp.id('b_corB1'), '{}'::jsonb, ARRAY['exemplo B1'], 1, 1);
INSERT INTO public.lead_distribution_queue (lead_id, status, summary) VALUES (pg_temp.id('l_A2'), 'pendente', 'Resumo de teste');

-- financeiro pessoal de cada corretor
INSERT INTO public.personal_incomes (category, description, amount, created_by) VALUES
  ('commission', 'Receita teste A1', 1000, pg_temp.id('u_corA1')), ('commission', 'Receita teste B1', 2000, pg_temp.id('u_corB1'));
INSERT INTO public.personal_expenses (category, description, amount, created_by) VALUES
  ('housing', 'Despesa teste A1', 100, pg_temp.id('u_corA1')), ('housing', 'Despesa teste B1', 200, pg_temp.id('u_corB1'));
INSERT INTO public.assistant_memory (scope, kind, title, content, user_id) VALUES
  ('user', 'preference', 'Memória teste A1', 'conteúdo A1', pg_temp.id('u_corA1'));
