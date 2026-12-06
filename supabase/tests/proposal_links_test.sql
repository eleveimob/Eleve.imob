-- Link de proposta: criação, visibilidade, autenticação com bloqueio, formulário, conclusão única, trilha encadeada, verificação e abuso.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK. Rode DEPOIS de 20261113120000_proposal_links.sql (e das seguintes, até 20261113160000_proposal_link_hardening.sql). A última linha deve ser PROPOSAL LINKS OK.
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
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text);
GRANT ALL ON ctx TO authenticated;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','gerA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a3','authenticated','authenticated','gerC@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b3','authenticated','authenticated','fifty@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000f1','authenticated','authenticated','jur@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger A',true),('00000000-0000-4000-8000-0000000000c2','Cor A Teste',true),('00000000-0000-4000-8000-0000000000d2','Cor B',true),
 ('00000000-0000-4000-8000-0000000000c3','Ger C',true),('00000000-0000-4000-8000-0000000000d3','Cor Fifty',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor' WHERE id='00000000-0000-4000-8000-0000000000a0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c3' WHERE id='00000000-0000-4000-8000-0000000000a3';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d2' WHERE id='00000000-0000-4000-8000-0000000000b2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d3' WHERE id='00000000-0000-4000-8000-0000000000b3';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='juridico' WHERE id='00000000-0000-4000-8000-0000000000f1';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000a0','admin');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role='gerente' WHERE u.email IN ('gerA@teste.invalid','gerC@teste.invalid') AND r.page_key NOT IN ('schedules','whatsapp','market','leads') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) SELECT id,'proposals',true FROM auth.users WHERE email IN ('corA@teste.invalid','corB@teste.invalid','fifty@teste.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) SELECT id,'proposals',false FROM auth.users WHERE email = 'jur@teste.invalid' ON CONFLICT DO NOTHING;
INSERT INTO public.management_teams (id, name, manager_broker_id, active) VALUES ('00000000-0000-4000-8000-0000000000e1','Eq A','00000000-0000-4000-8000-0000000000c1',true),('00000000-0000-4000-8000-0000000000e3','Eq C','00000000-0000-4000-8000-0000000000c3',true);
INSERT INTO public.management_team_members (team_id, broker_id) VALUES ('00000000-0000-4000-8000-0000000000e1','00000000-0000-4000-8000-0000000000c2'),('00000000-0000-4000-8000-0000000000e3','00000000-0000-4000-8000-0000000000d3');
SET LOCAL session_replication_role = replica;
INSERT INTO public.leads (id, name, phone, source, stage, owner_broker_id) VALUES ('00000000-0000-4000-8000-000000000a01','Lead Teste','12900000000','manual','visit','00000000-0000-4000-8000-0000000000c2');
SET LOCAL session_replication_role = origin;

-- ---- Criação (corretor A, com Fifty)
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
INSERT INTO ctx SELECT 'l1', public.create_proposal_link('purchase', 'AP-777', 'Rua Teste, 10, Centro', 650000, 'Fulano de Tal Teste', '12999990000', NULL,
  ARRAY['00000000-0000-4000-8000-0000000000d3']::uuid[], '00000000-0000-4000-8000-000000000a01', 15, NULL)::text;
-- Com CPF exigido (CPF fictício válido 529.982.247-25)
INSERT INTO ctx SELECT 'l2', public.create_proposal_link('purchase', 'AP-778', 'Rua Teste, 11', 500000, 'Beltrano Teste', NULL, '52998224725', NULL, NULL, 15, NULL)::text;
SELECT pg_temp.expect_error('CPF inválido no cadastro do link', 'SELECT public.create_proposal_link(''purchase'', ''X'', NULL, 1, ''Fulano Teste'', NULL, ''11111111111'')');
SELECT pg_temp.expect_error('tipo inválido', 'SELECT public.create_proposal_link(''outro'', ''X'', NULL, 1, ''Fulano Teste'', NULL, NULL)');
RESET ROLE;

SELECT pg_temp.expect('token tem 64 hex e código 6 dígitos; nada em claro no banco', (SELECT (v::jsonb ->> 'token') ~ '^[0-9a-f]{64}$' AND (v::jsonb ->> 'code') ~ '^\d{6}$' FROM ctx WHERE k = 'l1')
  AND pg_temp.n('SELECT count(*) FROM public.proposal_links WHERE token_hash = (SELECT v::jsonb ->> ''token'' FROM ctx WHERE k = ''l1'')') = 0);
SELECT pg_temp.expect('o 1º evento (created) está na trilha', pg_temp.n('SELECT count(*) FROM public.proposal_link_events WHERE event = ''created''') = 2);

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect_error('lead de outro corretor', 'SELECT public.create_proposal_link(''purchase'', ''X'', NULL, 1, ''Fulano Teste'', NULL, NULL, NULL, ''00000000-0000-4000-8000-000000000a01'', 15, NULL)');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f1');
SELECT pg_temp.expect_error('jurídico (sem gestão de propostas) NÃO cria link', 'SELECT public.create_proposal_link(''purchase'', ''X'', NULL, 1, ''Fulano Teste'', NULL, NULL)');
RESET ROLE;

-- ---- Visibilidade
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('corretor dono vê os 2 links', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 2);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect('outro corretor NÃO vê nenhum', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 0 AND pg_temp.n('SELECT count(*) FROM public.proposal_link_events') = 0);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b3');
SELECT pg_temp.expect('parceiro Fifty vê o link compartilhado (e só ele)', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 1);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.expect('gerente da equipe vê os links da equipe', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 2);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.expect('gerente de OUTRA equipe NÃO vê', pg_temp.n('SELECT count(*) FROM public.proposal_links WHERE broker_id = ''00000000-0000-4000-8000-0000000000c2''') = 0);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT pg_temp.expect('gestor vê tudo', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 2);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000f1');
SELECT pg_temp.expect('jurídico NÃO vê links (nem a trilha)', pg_temp.n('SELECT count(*) FROM public.proposal_links') = 0);
RESET ROLE;

-- ---- Escrita direta e funções internas fechadas para usuários
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect_error('corretor NÃO altera o link direto', 'UPDATE public.proposal_links SET expires_at = now() + interval ''400 days''');
SELECT pg_temp.expect_error('corretor NÃO apaga o link direto', 'DELETE FROM public.proposal_links');
SELECT pg_temp.expect_error('corretor NÃO insere evento direto', 'INSERT INTO public.proposal_link_events (link_id, event) SELECT id, ''x'' FROM public.proposal_links LIMIT 1');
SELECT pg_temp.expect_error('usuário logado NÃO chama o unlock interno', 'SELECT public.proposal_link_unlock(''a'', NULL, ''1'', NULL, NULL)');
SELECT pg_temp.expect_error('usuário logado NÃO chama o finish interno', 'SELECT public.proposal_link_finish(''a'', NULL, ''1'', ''{}''::jsonb, ''x'', ''x'', ''x'', ''x'', ''x'', ''x'', ''x'', NULL, NULL, now())');
SELECT pg_temp.expect_error('usuário logado NÃO registra documento de proposta sem upload (a exceção só vale dentro do link)', 'INSERT INTO public.lead_documents (lead_id, kind, storage_path, file_name, uploaded_by) VALUES (''00000000-0000-4000-8000-000000000a01'', ''proposal'', ''x/y/z.pdf'', ''z.pdf'', ''00000000-0000-4000-8000-0000000000a2'')');
RESET ROLE;

-- ---- peek e autenticação
SELECT pg_temp.expect('peek de token inventado = invalid', public.proposal_link_peek(repeat('a', 64), '1.1.1.1') ->> 'state' = 'invalid');
SELECT pg_temp.expect('peek de token malformado = invalid', public.proposal_link_peek('abc', '1.1.1.1') ->> 'state' = 'invalid');
SELECT pg_temp.expect('peek do link 1 = ok, sem CPF exigido', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '2.2.2.2') FROM ctx WHERE k = 'l1') ->> 'state' = 'ok');
SELECT pg_temp.expect('peek do link 2 = ok, exige CPF', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '2.2.2.2') FROM ctx WHERE k = 'l2') ->> 'needs_cpf' = 'true');
SELECT pg_temp.expect('peek NÃO devolve imóvel, corretor nem nome do cliente', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '2.2.2.2')::text !~ '(AP-777|Fulano|Cor A)' FROM ctx WHERE k = 'l1'));

SELECT pg_temp.expect('código errado dá a mensagem genérica', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, '000000', '3.3.3.3', 'teste') ->> 'error' = 'Não foi possível abrir. Confira o link e o código.' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('token inventado dá a MESMA mensagem (não revela se o link existe)', public.proposal_link_unlock(repeat('b', 64), NULL, '123456', '3.3.3.3', 'teste') ->> 'error' = 'Não foi possível abrir. Confira o link e o código.');
-- 5 erros bloqueiam por 15 minutos
SELECT public.proposal_link_unlock((SELECT v::jsonb ->> 'token' FROM ctx WHERE k = 'l1'), NULL, '000001', '4.4.4.4', 'teste') FROM generate_series(1, 4);
SELECT pg_temp.expect('após 5 erros o link bloqueia, mesmo com o código certo', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', '5.5.5.5', 'teste') ->> 'error' LIKE 'Muitas tentativas incorretas%' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('peek informa bloqueio', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '5.5.5.5') ->> 'state' = 'locked' FROM ctx WHERE k = 'l1'));
UPDATE public.proposal_links SET locked_until = NULL, failed_attempts = 0 WHERE id = (SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l1');

SELECT pg_temp.expect('CPF exigido: CPF errado dá a mesma mensagem genérica', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', '11144477735', v::jsonb ->> 'code', '6.6.6.6', 'teste') ->> 'error' = 'Não foi possível abrir. Confira o link e o código.' FROM ctx WHERE k = 'l2'));
SELECT pg_temp.expect('CPF exigido: sem CPF também falha', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', '6.6.6.6', 'teste') ->> 'ok' = 'false' FROM ctx WHERE k = 'l2'));
SELECT pg_temp.expect('CPF + código certos abrem e o método fica registrado', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', '529.982.247-25', v::jsonb ->> 'code', '6.6.6.6', 'teste') ->> 'method' = 'codigo_de_acesso+cpf' FROM ctx WHERE k = 'l2'));

-- bloqueio por IP: 20 erros em 10 min
SELECT public.esign_rate_miss('9.9.9.9') FROM generate_series(1, 21);
SELECT pg_temp.expect('IP com muitas tentativas é bloqueado', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '9.9.9.9') ->> 'state' = 'blocked' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('IP bloqueado não autentica nem com o código certo', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', '9.9.9.9', 'teste') ->> 'ok' = 'false' FROM ctx WHERE k = 'l1'));

-- ---- Abrir (link 1) e devolver só o necessário
SELECT pg_temp.expect('código certo abre, devolve imóvel e primeiro nome do corretor', (SELECT (u -> 'link' ->> 'property_code') = 'AP-777' AND (u -> 'link' ->> 'broker_first_name') = 'Cor' AND (u ->> 'state') = 'open'
  FROM (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', '7.7.7.7', 'teste') u FROM ctx WHERE k = 'l1') x));
SELECT pg_temp.expect('o link passou para "aberto"', (SELECT status = 'opened' FROM public.proposal_links WHERE id = (SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l1')));

-- ---- Conclusão: validações do formulário
CREATE TEMP TABLE form (ok jsonb, bad_cpf jsonb, bad_value jsonb, no_consent jsonb);
INSERT INTO form VALUES (
 '{"proponent":{"name":"Fulano de Tal Teste","cpf":"529.982.247-25","rg":"12.345.678-9","birth_date":"1985-03-10","marital_status":"casado","nationality":"brasileira","profession":"engenheiro","email":"fulano@teste.invalid","phone":"(12) 99999-0000","address":{"street":"Rua das Flores","number":"100","neighborhood":"Centro","city":"Caraguatatuba","state":"SP","zip":"11660-000"}},
   "second":{"name":"Cônjuge Teste","cpf":"111.444.777-35"},
   "offer":{"value":620000,"value_words":"seiscentos e vinte mil reais","payment_method":"financiamento","down_payment":150000,"fgts":"sim, R$ 30.000","deadline_days":"60","valid_until":"2026-12-31","conditions_text":"Condições de teste","notes":"obs"},
   "consent":{"lgpd":"true","method":"true"},
   "property_code":"HACK-1","broker_id":"00000000-0000-4000-8000-0000000000d2","asking_value":1,"status":"aceita"}'::jsonb,
 '{"proponent":{"name":"Fulano Teste","cpf":"111.111.111-11","email":"a@b.co","phone":"12999990000","address":{"street":"R","city":"C"}},"offer":{"value":1,"payment_method":"x"},"consent":{"lgpd":"true","method":"true"}}'::jsonb,
 '{"proponent":{"name":"Fulano Teste","cpf":"529.982.247-25","email":"a@b.co","phone":"12999990000","address":{"street":"R","city":"C"}},"offer":{"value":-5,"payment_method":"x"},"consent":{"lgpd":"true","method":"true"}}'::jsonb,
 '{"proponent":{"name":"Fulano Teste","cpf":"529.982.247-25","email":"a@b.co","phone":"12999990000","address":{"street":"R","city":"C"}},"offer":{"value":10,"payment_method":"x"},"consent":{"lgpd":"true"}}'::jsonb);
SELECT pg_temp.expect_error('CPF inválido no formulário', 'SELECT public.proposal_link_clean_form((SELECT bad_cpf FROM form))');
SELECT pg_temp.expect_error('valor negativo', 'SELECT public.proposal_link_clean_form((SELECT bad_value FROM form))');
SELECT pg_temp.expect_error('sem aceite do método/LGPD', 'SELECT public.proposal_link_clean_form((SELECT no_consent FROM form))');
SELECT pg_temp.expect('campos protegidos enviados pelo cliente são descartados', (SELECT NOT (public.proposal_link_clean_form(ok) ? 'property_code') AND NOT (public.proposal_link_clean_form(ok) ? 'broker_id') AND NOT (public.proposal_link_clean_form(ok) ? 'status') FROM form));

-- ---- Endurecimento (20261113160000): datas que existem e teto da trilha que não derruba a conclusão
SELECT pg_temp.expect_error('validade 30/02 é recusada', 'SELECT public.proposal_link_clean_form(jsonb_set((SELECT ok FROM form), ''{offer,valid_until}'', ''"2026-02-30"''))');
SELECT pg_temp.expect_error('nascimento inexistente é recusado', 'SELECT public.proposal_link_clean_form(jsonb_set((SELECT ok FROM form), ''{proponent,birth_date}'', ''"1985-13-40"''))');
SELECT pg_temp.expect_error('nascimento no futuro é recusado', 'SELECT public.proposal_link_clean_form(jsonb_set((SELECT ok FROM form), ''{proponent,birth_date}'', ''"2999-01-01"''))');
SELECT pg_temp.expect('validade e nascimento válidos continuam passando', (SELECT public.proposal_link_clean_form(ok) -> 'offer' ->> 'valid_until' = '2026-12-31' FROM form));
CREATE TEMP TABLE cap_link (id uuid);
WITH ins AS (INSERT INTO public.proposal_links (token_hash, code_hash, created_by, proponent_name, expires_at)
  SELECT repeat('a', 64), repeat('b', 64), created_by, 'Teste Teto', now() + interval '1 day' FROM public.proposal_links LIMIT 1 RETURNING id)
INSERT INTO cap_link SELECT id FROM ins;
SELECT public.proposal_link_log((SELECT id FROM cap_link), 'auth_failed', '9.9.9.9', 't', '{}'::jsonb) FROM generate_series(1, 230);
SELECT pg_temp.expect('o teto de eventos comuns não levanta erro e para em 200', (SELECT count(*) = 200 FROM public.proposal_link_events WHERE link_id = (SELECT id FROM cap_link)));
SELECT public.proposal_link_log((SELECT id FROM cap_link), 'signed', '9.9.9.9', 't', '{}'::jsonb);
SELECT pg_temp.expect('evento essencial ainda é gravado depois do teto', (SELECT count(*) = 201 FROM public.proposal_link_events WHERE link_id = (SELECT id FROM cap_link)));
DELETE FROM public.proposal_links WHERE id = (SELECT id FROM cap_link);   -- não deixa a massa do teto nos testes seguintes

-- finish exige arquivos do PRÓPRIO link
SELECT pg_temp.expect_error('arquivos de outro link são recusados', format('SELECT public.proposal_link_finish(%L, NULL, %L, (SELECT ok FROM form), ''PRP-261113-ABCDEF'', ''outro/sig.png'', ''outro/self.jpg'', ''x/p.pdf'', %L, %L, ''draw'', ''7.7.7.7'', ''t'', now())',
  (SELECT v::jsonb ->> 'token' FROM ctx WHERE k = 'l1'), (SELECT v::jsonb ->> 'code' FROM ctx WHERE k = 'l1'), repeat('a', 64), repeat('b', 64)));
SELECT pg_temp.expect_error('protocolo fora do padrão', format('SELECT public.proposal_link_finish(%L, NULL, %L, (SELECT ok FROM form), ''QUALQUER'', %L, %L, ''x/p.pdf'', %L, %L, ''draw'', ''7.7.7.7'', ''t'', now())',
  (SELECT v::jsonb ->> 'token' FROM ctx WHERE k = 'l1'), (SELECT v::jsonb ->> 'code' FROM ctx WHERE k = 'l1'), (SELECT (v::jsonb ->> 'id') || '/sig.png' FROM ctx WHERE k = 'l1'), (SELECT (v::jsonb ->> 'id') || '/self.jpg' FROM ctx WHERE k = 'l1'), repeat('a', 64), repeat('b', 64)));
SELECT pg_temp.expect('nada foi criado pelas tentativas recusadas', pg_temp.n('SELECT count(*) FROM public.proposal_link_submissions') = 0 AND pg_temp.n('SELECT count(*) FROM public.purchase_proposals WHERE buyer_name LIKE ''Fulano de Tal%''') = 0);

-- conclusão válida
INSERT INTO ctx SELECT 'fin', public.proposal_link_finish((SELECT v::jsonb ->> 'token' FROM ctx WHERE k = 'l1'), NULL, (SELECT v::jsonb ->> 'code' FROM ctx WHERE k = 'l1'), (SELECT ok FROM form), 'PRP-261113-ABCDEF',
   (SELECT (v::jsonb ->> 'id') || '/signature.png' FROM ctx WHERE k = 'l1'), (SELECT (v::jsonb ->> 'id') || '/selfie.jpg' FROM ctx WHERE k = 'l1'),
   '00000000-0000-4000-8000-0000000000a2/proposta.pdf', repeat('a', 64), repeat('b', 64), 'draw', '7.7.7.7', 'Teste/1.0', now())::text;
SELECT pg_temp.expect('conclusão ok com protocolo', (SELECT (v::jsonb ->> 'ok') = 'true' AND (v::jsonb ->> 'protocol') = 'PRP-261113-ABCDEF' FROM ctx WHERE k = 'fin'));
SELECT pg_temp.expect('proposta criada em Propostas com os dados do link (não os do cliente)', (SELECT property_code = 'AP-777' AND broker_id = '00000000-0000-4000-8000-0000000000c2' AND asking_value = 650000 AND status = 'formalizada'
   AND offered_value = 620000 AND down_payment = 150000 AND buyer_name = 'Fulano de Tal Teste' AND is_fifty AND fifty_broker_id = '00000000-0000-4000-8000-0000000000d3'
   AND attachment_path = '00000000-0000-4000-8000-0000000000a2/proposta.pdf' AND lead_id = '00000000-0000-4000-8000-000000000a01' FROM public.purchase_proposals WHERE buyer_name = 'Fulano de Tal Teste'));
SELECT pg_temp.expect('o lead de origem foi para Proposta, com a proposta assinada como documento', (SELECT stage = 'proposal' FROM public.leads WHERE id = '00000000-0000-4000-8000-000000000a01')
  AND pg_temp.n('SELECT count(*) FROM public.lead_documents WHERE lead_id = ''00000000-0000-4000-8000-000000000a01'' AND kind = ''proposal''') = 1
  AND (SELECT (v::jsonb ->> 'lead_document_path') LIKE '00000000-0000-4000-8000-0000000000a2/00000000-0000-4000-8000-000000000a01/proposta-assinada-PRP-%' FROM ctx WHERE k = 'fin'));
SELECT pg_temp.expect('o link ficou "submitted" e ligado à proposta', (SELECT status = 'submitted' AND proposal_id IS NOT NULL FROM public.proposal_links WHERE id = (SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l1')));
SELECT pg_temp.expect('o formulário guardado não tem os campos protegidos', (SELECT NOT (form ? 'property_code') AND NOT (form ? 'broker_id') AND (form -> 'offer' ->> 'value') = '620000' FROM public.proposal_link_submissions WHERE protocol = 'PRP-261113-ABCDEF'));

-- uso único
SELECT pg_temp.expect('segundo envio é recusado', (SELECT public.proposal_link_finish(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', (SELECT ok FROM form), 'PRP-261113-ABCDE0', 'x/s.png', 'x/f.jpg', 'x/p.pdf', repeat('a', 64), repeat('b', 64), 'draw', '7.7.7.7', 't', now()) ->> 'ok' = 'false' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('depois de enviado, o link só mostra o comprovante', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', NULL, v::jsonb ->> 'code', '7.7.7.7', 't') ->> 'state' = 'submitted' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('peek informa "submitted"', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '8.8.8.8') ->> 'state' = 'submitted' FROM ctx WHERE k = 'l1'));
SELECT pg_temp.expect('só UMA proposta foi criada', pg_temp.n('SELECT count(*) FROM public.purchase_proposals WHERE buyer_name = ''Fulano de Tal Teste''') = 1);

-- trilha e verificação pública
SELECT pg_temp.expect('trilha completa: created, authenticated, form_submitted, selfie_captured, signed', (SELECT array_agg(event ORDER BY id) @> ARRAY['created', 'authenticated', 'form_submitted', 'selfie_captured', 'signed'] FROM public.proposal_link_events WHERE link_id = (SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l1')));
SELECT pg_temp.expect('verificação por protocolo: cadeia íntegra e sem dados pessoais', (SELECT (r ->> 'chain_ok') = 'true' AND (r ->> 'signature_level') = 'simple' AND r::text !~ '(Fulano|529|fulano@)' FROM (SELECT public.proposal_link_verify('prp-261113-abcdef') r) x));
SELECT pg_temp.expect('verificação pelo hash do PDF', (public.proposal_link_verify(repeat('a', 64)) ->> 'protocol') = 'PRP-261113-ABCDEF');
SELECT pg_temp.expect('verificação de código inexistente devolve nulo', public.proposal_link_verify('PRP-000000-000000') IS NULL AND public.proposal_link_verify('lixo') IS NULL);

-- imutabilidade
SELECT pg_temp.expect_error('a submissão não é editável', 'UPDATE public.proposal_link_submissions SET protocol = ''PRP-111111-111111''');
SELECT pg_temp.expect_error('a submissão não é apagável', 'DELETE FROM public.proposal_link_submissions');
SELECT pg_temp.expect_error('a trilha não é editável', 'UPDATE public.proposal_link_events SET event = ''x''');
SELECT pg_temp.expect_error('a trilha não é apagável', 'DELETE FROM public.proposal_link_events');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT pg_temp.expect_error('cancelar link já enviado', format('SELECT public.cancel_proposal_link(%L::uuid)', (SELECT v::jsonb ->> 'id' FROM ctx WHERE k = 'l1')));
RESET ROLE;

-- ---- Cancelar e reenviar (link 2)
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect_error('outro corretor NÃO cancela o link alheio', format('SELECT public.cancel_proposal_link(%L::uuid)', (SELECT v::jsonb ->> 'id' FROM ctx WHERE k = 'l2')));
SELECT pg_temp.expect_error('outro corretor NÃO reenvia o link alheio', format('SELECT public.reissue_proposal_link(%L::uuid)', (SELECT v::jsonb ->> 'id' FROM ctx WHERE k = 'l2')));
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
INSERT INTO ctx SELECT 'l2b', public.reissue_proposal_link((SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l2'))::text;
RESET ROLE;
SELECT pg_temp.expect('reenvio invalida token e código antigos', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '1.2.3.4') ->> 'state' = 'invalid' FROM ctx WHERE k = 'l2'));
SELECT pg_temp.expect('reenvio: o novo token e código abrem', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', '52998224725', v::jsonb ->> 'code', '1.2.3.4', 't') ->> 'ok' = 'true' FROM ctx WHERE k = 'l2b'));
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT public.cancel_proposal_link((SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l2b'));
RESET ROLE;
SELECT pg_temp.expect('link cancelado: com o código certo diz que foi cancelado', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', '52998224725', v::jsonb ->> 'code', '1.2.3.4', 't') ->> 'error' = 'Este link foi cancelado pelo corretor.' FROM ctx WHERE k = 'l2b'));
SELECT pg_temp.expect('link cancelado: peek = cancelled', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '1.2.3.5') ->> 'state' = 'cancelled' FROM ctx WHERE k = 'l2b'));
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect_error('link cancelado não é reenviado', format('SELECT public.reissue_proposal_link(%L::uuid)', (SELECT v::jsonb ->> 'id' FROM ctx WHERE k = 'l2b')));
RESET ROLE;

-- ---- Expirado
UPDATE public.proposal_links SET status = 'pending', expires_at = now() - interval '1 day' WHERE id = (SELECT (v::jsonb ->> 'id')::uuid FROM ctx WHERE k = 'l2b');
SELECT pg_temp.expect('link expirado: peek = expired', (SELECT public.proposal_link_peek(v::jsonb ->> 'token', '1.2.3.6') ->> 'state' = 'expired' FROM ctx WHERE k = 'l2b'));
SELECT pg_temp.expect('link expirado: não abre nem com o código certo', (SELECT public.proposal_link_unlock(v::jsonb ->> 'token', '52998224725', v::jsonb ->> 'code', '1.2.3.6', 't') ->> 'ok' = 'false' FROM ctx WHERE k = 'l2b'));

SELECT 'PROPOSAL LINKS OK' AS resultado;
ROLLBACK;
