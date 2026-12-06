-- Teste do fluxo de aprovação de captações (RLS, RPC, gatilho de proteção e contagem). Rode DEPOIS de aplicar 20261104180000_capture_approval.sql.
-- Contas, corretores e equipes FICTÍCIOS criados na transação, que termina em ROLLBACK. Última linha: CAPTURAS OK.

-- Atores: gestor, gerente A (equipe A), gerente B (equipe B), corretor A (equipe A) e corretor B (equipe B).

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
-- volta ao papel original E limpa as credenciais do último usuário (senão auth.uid() continuaria preenchido)
CREATE OR REPLACE FUNCTION pg_temp.back() RETURNS void LANGUAGE plpgsql AS $ BEGIN EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.jwt.claim.sub', '', true); END $;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; RAISE NOTICE 'ok: %', _name; END $$;
-- executa um comando que DEVE falhar
CREATE OR REPLACE FUNCTION pg_temp.expect_error(_name text, _sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ok: % (%)', _name, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FALHOU: % deveria ter sido recusado', _name;
END $$;

-- conta as linhas afetadas por um comando (comandos com WITH que alteram dados não podem ficar dentro de subconsultas)
CREATE OR REPLACE FUNCTION pg_temp.affected(_sql text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;

-- ids fictícios
CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
INSERT INTO ids VALUES
  ('u_gestor', '00000000-0000-4000-8000-0000000000a0'), ('u_gerA', '00000000-0000-4000-8000-0000000000a1'),
  ('u_gerB', '00000000-0000-4000-8000-0000000000b1'), ('u_corA', '00000000-0000-4000-8000-0000000000a2'),
  ('u_corB', '00000000-0000-4000-8000-0000000000b2'),
  ('b_gerA', '00000000-0000-4000-8000-0000000000c1'), ('b_gerB', '00000000-0000-4000-8000-0000000000d1'),
  ('b_corA', '00000000-0000-4000-8000-0000000000c2'), ('b_corB', '00000000-0000-4000-8000-0000000000d2'),
  ('t_A', '00000000-0000-4000-8000-0000000000e1'), ('t_B', '00000000-0000-4000-8000-0000000000e2');
GRANT SELECT ON ids TO authenticated;
CREATE FUNCTION pg_temp.id(_k text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT v FROM ids WHERE k = _k $$;

INSERT INTO auth.users (id, aud, role, email)
  SELECT v, 'authenticated', 'authenticated', k || '@teste.invalid' FROM ids WHERE left(k, 2) = 'u_';
INSERT INTO public.brokers (id, name, active) VALUES
  (pg_temp.id('b_gerA'), 'Gerente Teste A', true), (pg_temp.id('b_gerB'), 'Gerente Teste B', true),
  (pg_temp.id('b_corA'), 'Corretor Teste A', true), (pg_temp.id('b_corB'), 'Corretor Teste B', true);
INSERT INTO public.profiles (id) SELECT v FROM ids WHERE left(k, 2) = 'u_' ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'gerente', broker_id = pg_temp.id('b_gerA') WHERE id = pg_temp.id('u_gerA');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'gerente', broker_id = pg_temp.id('b_gerB') WHERE id = pg_temp.id('u_gerB');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corA') WHERE id = pg_temp.id('u_corA');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor', broker_id = pg_temp.id('b_corB') WHERE id = pg_temp.id('u_corB');
UPDATE public.profiles SET approved = true, access_status = 'approved', assigned_role = 'corretor' WHERE id = pg_temp.id('u_gestor');
INSERT INTO public.user_roles (user_id, role) VALUES (pg_temp.id('u_gestor'), 'admin');

-- permissões de página: gerentes copiam a matriz do perfil; corretores recebem o dashboard
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.v, r.page_key, r.can_manage FROM ids u JOIN public.rbac_role_pages r ON r.role = 'gerente' WHERE u.k IN ('u_gerA', 'u_gerB') AND r.page_key NOT IN ('schedules', 'whatsapp', 'market', 'leads')
  ON CONFLICT DO NOTHING;
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT i.v, p.k, false FROM ids i CROSS JOIN (VALUES ('dashboard'), ('captures')) p(k) WHERE i.k IN ('u_corA', 'u_corB') ON CONFLICT DO NOTHING;

INSERT INTO public.management_teams (id, name, manager_broker_id, active) VALUES
  (pg_temp.id('t_A'), 'Equipe Teste A', pg_temp.id('b_gerA'), true), (pg_temp.id('t_B'), 'Equipe Teste B', pg_temp.id('b_gerB'), true);
INSERT INTO public.management_team_members (team_id, broker_id) VALUES
  (pg_temp.id('t_A'), pg_temp.id('b_corA')), (pg_temp.id('t_B'), pg_temp.id('b_corB'));

-- roleta de hoje (no fuso de São Paulo) com os dois corretores fictícios
WITH d AS (
  INSERT INTO public.attendance_days (attendance_date) VALUES ((now() AT TIME ZONE 'America/Sao_Paulo')::date)
  ON CONFLICT (attendance_date) DO UPDATE SET attendance_date = EXCLUDED.attendance_date RETURNING id)
INSERT INTO public.attendance_entries (day_id, broker_id, draw_order, status)
  SELECT d.id, pg_temp.id('b_corA'), 900, 'present'::public.attendance_status FROM d UNION ALL SELECT d.id, pg_temp.id('b_corB'), 901, 'present'::public.attendance_status FROM d;

-- escala de hoje: A de manhã, B à tarde
INSERT INTO public.duty_schedules (title, start_date, days, locations, broker_ids, assignments, colors)
VALUES ('Escala de teste', (now() AT TIME ZONE 'America/Sao_Paulo')::date, 1,
  '[{"id":"loc-teste","name":"Plantão Teste"}]'::jsonb,
  ARRAY[pg_temp.id('b_corA'), pg_temp.id('b_corB')],
  jsonb_build_object(
    'loc-teste|' || ((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text || '|morning', pg_temp.id('b_corA')::text,
    'loc-teste|' || ((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text || '|afternoon', pg_temp.id('b_corB')::text),
  '{}'::jsonb);

INSERT INTO public.duty_schedules (title, start_date, days, locations, broker_ids, assignments, colors)
VALUES ('Escala de teste ontem', ((now() AT TIME ZONE 'America/Sao_Paulo')::date) - 1, 1,
  '[{"id":"loc-teste","name":"Plantão Teste"}]'::jsonb, ARRAY[pg_temp.id('b_corB')],
  jsonb_build_object('loc-teste|' || (((now() AT TIME ZONE 'America/Sao_Paulo')::date) - 1)::text || '|morning', pg_temp.id('b_corB')::text), '{}'::jsonb);

CREATE TEMP TABLE ctx AS SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje;
GRANT SELECT ON ctx TO authenticated;

/* ------------------------------------------------------------------------- registro */
-- Sistema (sem usuário logado): sem valor informado, fica pendente.
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at)
VALUES ('00000000-0000-4000-8000-00000000f001', pg_temp.id('b_corA'), 'TESTE-A1', 500000, current_date);
SELECT pg_temp.expect('captação criada pelo sistema entra pendente',
  (SELECT approval_status FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f001') = 'pending');

-- Gestor registra para o corretor A: NÃO nasce aprovada (espera o gerente da equipe); o gestor NÃO decide, quem decide é o gerente da equipe.
SELECT pg_temp.as_user(pg_temp.id('u_gestor'));
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at)
VALUES ('00000000-0000-4000-8000-00000000f002', pg_temp.id('b_corA'), 'TESTE-A2', 400000, current_date);
SELECT pg_temp.expect('gestor registra para outro corretor e a captação nasce pendente',
  (SELECT approval_status FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f002') = 'pending');
SELECT pg_temp.expect_error('gestor NÃO decide captação (só o gerente da equipe)', $q$SELECT public.decide_capture('00000000-0000-4000-8000-00000000f002', 'approved')$q$);
SELECT pg_temp.back();
SELECT pg_temp.as_user(pg_temp.id('u_gerA'));
SELECT public.decide_capture('00000000-0000-4000-8000-00000000f002', 'approved');
SELECT pg_temp.expect('gerente da equipe aprova pela RPC e a captação passa a contar',
  (SELECT approval_status FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f002') = 'approved');
SELECT pg_temp.back();

/* ------------------------------------------------------------------------- isolamento e decisão */
SELECT pg_temp.as_user(pg_temp.id('u_corA'));
SELECT pg_temp.expect('corretor vê a própria captação pendente com o status',
  (SELECT count(*) FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f001' AND approval_status = 'pending') = 1);
SELECT pg_temp.expect_error('corretor NÃO aprova a própria captação (RPC)', $q$SELECT public.decide_capture('00000000-0000-4000-8000-00000000f001', 'approved')$q$);
SELECT pg_temp.expect('corretor não muda o status por UPDATE direto (sem política de UPDATE, 0 linhas)',
  pg_temp.affected($q$UPDATE public.property_captures SET approval_status = 'approved' WHERE id = '00000000-0000-4000-8000-00000000f001'$q$) = 0);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gerB'));
SELECT pg_temp.expect('gerente da equipe B não vê captação do corretor da equipe A',
  (SELECT count(*) FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f001') = 0);
SELECT pg_temp.expect_error('gerente da equipe B não aprova captação da equipe A', $q$SELECT public.decide_capture('00000000-0000-4000-8000-00000000f001', 'approved')$q$);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gerA'));
SELECT pg_temp.expect_error('recusa exige motivo', $q$SELECT public.decide_capture('00000000-0000-4000-8000-00000000f001', 'rejected', '')$q$);
SELECT pg_temp.expect_error('gerente não muda o status por UPDATE direto', $q$UPDATE public.property_captures SET approval_status = 'approved' WHERE id = '00000000-0000-4000-8000-00000000f001'$q$);
SELECT pg_temp.expect('gerente da equipe aprova pela RPC',
  (public.decide_capture('00000000-0000-4000-8000-00000000f001', 'approved') ->> 'changed')::boolean);
SELECT pg_temp.expect('captação ficou aprovada, com quem decidiu e quando',
  (SELECT approval_status = 'approved' AND decided_by = pg_temp.id('u_gerA') AND decided_at IS NOT NULL FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f001'));
SELECT pg_temp.expect_error('captação já decidida não é decidida de novo pelo gerente', $q$SELECT public.decide_capture('00000000-0000-4000-8000-00000000f001', 'rejected', 'motivo qualquer')$q$);
-- editar campo de contagem como gerente aprovador mantém aprovada
UPDATE public.property_captures SET property_value = 510000 WHERE id = '00000000-0000-4000-8000-00000000f001';
SELECT pg_temp.expect('gerente aprovador edita e a captação continua aprovada',
  (SELECT approval_status FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f001') = 'approved');
SELECT pg_temp.back();

/* ------------------------------------------------------------------------- recusa pelo gerente e contagem */
SELECT pg_temp.as_user(pg_temp.id('u_gestor'));
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at)
VALUES ('00000000-0000-4000-8000-00000000f004', pg_temp.id('b_corA'), 'TESTE-A4', 100000, current_date);
SELECT pg_temp.back();
SELECT pg_temp.as_user(pg_temp.id('u_gerA'));
SELECT public.decide_capture('00000000-0000-4000-8000-00000000f004', 'rejected', 'Autorização ilegível');
SELECT pg_temp.expect('gerente da equipe recusa com motivo',
  (SELECT approval_status = 'rejected' AND rejection_reason = 'Autorização ilegível' FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f004'));
SELECT pg_temp.back();

-- Pendente e recusada não contam: o corretor A tem f001 e f002 aprovadas, f004 recusada e (se existir) outra pendente.
INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at)
VALUES ('00000000-0000-4000-8000-00000000f005', pg_temp.id('b_corA'), 'TESTE-A5', 100000, current_date);
SELECT pg_temp.as_user(pg_temp.id('u_gestor'));
SELECT pg_temp.expect('visão da equipe conta só as aprovadas do corretor A (f001 e f002 de 4 registradas)',
  (SELECT captures_count FROM public.manager_team_overview(extract(year from public.commercial_competence(current_date))::int, extract(month from public.commercial_competence(current_date))::int) WHERE broker_id = pg_temp.id('b_corA') LIMIT 1) = 2);
SELECT pg_temp.back();

/* ------------------------------------------------------------------------- aprovada editada por quem não aprova volta para pendente */
SELECT set_config('eleve.capture_rpc', 'off', true);
SELECT pg_temp.as_user(pg_temp.id('u_gerB'));
-- gerente B não é aprovador do corretor A; mesmo que o RLS permita editar, a captação aprovada volta a pendente
SELECT pg_temp.affected($q$UPDATE public.property_captures SET property_value = 1 WHERE id = '00000000-0000-4000-8000-00000000f002'$q$);
SELECT pg_temp.back();
SELECT pg_temp.expect('captação aprovada alterada por quem não é aprovador ou volta a pendente ou não foi alterada',
  (SELECT approval_status = 'pending' OR property_value = 400000 FROM public.property_captures WHERE id = '00000000-0000-4000-8000-00000000f002'));

/* ------------------------------------------------------------------------- auditoria */
SELECT pg_temp.expect('auditoria registra o registro e a decisão',
  (SELECT count(*) FROM public.capture_approval_audit WHERE capture_id = '00000000-0000-4000-8000-00000000f001') >= 2);
SELECT pg_temp.as_user(pg_temp.id('u_gerB'));
SELECT pg_temp.expect('gerente de outra equipe não lê a auditoria da captação alheia',
  (SELECT count(*) FROM public.capture_approval_audit WHERE capture_id = '00000000-0000-4000-8000-00000000f001') = 0);
SELECT pg_temp.expect_error('ninguém grava direto na auditoria', $q$INSERT INTO public.capture_approval_audit (capture_id, event, to_status) VALUES (gen_random_uuid(), 'approved', 'approved')$q$);
SELECT pg_temp.back();

SELECT 'CAPTURAS OK' AS resultado;
ROLLBACK;
