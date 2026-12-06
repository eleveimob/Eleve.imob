-- Teste de RLS da roleta da equipe e dos relatórios de plantão. Rode DEPOIS de aplicar 20261104140000_manager_roulette_and_duty_reports.sql.
-- Tudo usa contas, corretores e equipes FICTÍCIOS criados dentro da transação, que termina em ROLLBACK: nada é gravado.
-- Se o script terminar sem erro, todas as verificações passaram (a última linha mostra "GERENCIAS OK").
--
-- Atores: gestor, gerente A (equipe A), gerente B (equipe B), corretor A (equipe A) e corretor B (equipe B).

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.back() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'RESET ROLE'; END $$;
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
  SELECT v, 'dashboard', false FROM ids WHERE k IN ('u_corA', 'u_corB') ON CONFLICT DO NOTHING;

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

/* ----------------------------------------------------------------------------------------------- ROLETA */
SELECT pg_temp.as_user(pg_temp.id('u_gerA'));
SELECT pg_temp.expect('gerente A lê a roleta do corretor da própria equipe',
  (SELECT count(*) FROM public.attendance_entries WHERE broker_id = pg_temp.id('b_corA')) = 1);
SELECT pg_temp.expect('gerente A NÃO lê a roleta do corretor da equipe B',
  (SELECT count(*) FROM public.attendance_entries WHERE broker_id = pg_temp.id('b_corB')) = 0);
SELECT pg_temp.expect('gerente A vê números da roleta só da própria equipe',
  (SELECT count(*) FROM jsonb_array_elements(public.manager_roulette_stats((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'brokers') b
     WHERE b ->> 'broker_id' = pg_temp.id('b_corA')::text) = 1
  AND (SELECT count(*) FROM jsonb_array_elements(public.manager_roulette_stats((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'brokers') b
     WHERE b ->> 'broker_id' = pg_temp.id('b_corB')::text) = 0);
SELECT pg_temp.expect('os números da roleta de hoje contam a presença do corretor da equipe',
  (SELECT (b ->> 'presence_days')::int FROM jsonb_array_elements(public.manager_roulette_stats((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'brokers') b
     WHERE b ->> 'broker_id' = pg_temp.id('b_corA')::text) = 1);
SELECT pg_temp.expect_error('período inválido (mais de um ano)', 'SELECT public.manager_roulette_stats(current_date - 400, current_date)');
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gerB'));
SELECT pg_temp.expect('gerente B NÃO lê a roleta da equipe A',
  (SELECT count(*) FROM public.attendance_entries WHERE broker_id = pg_temp.id('b_corA')) = 0);
SELECT pg_temp.expect('gerente B vê a própria equipe',
  (SELECT count(*) FROM public.attendance_entries WHERE broker_id = pg_temp.id('b_corB')) = 1);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gestor'));
SELECT pg_temp.expect('gestor lê a roleta de todas as equipes',
  (SELECT count(*) FROM public.attendance_entries WHERE broker_id IN (pg_temp.id('b_corA'), pg_temp.id('b_corB'))) = 2);
SELECT pg_temp.expect('gestor vê os números dos dois corretores',
  (SELECT count(*) FROM jsonb_array_elements(public.manager_roulette_stats((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'brokers') b
     WHERE b ->> 'broker_id' IN (pg_temp.id('b_corA')::text, pg_temp.id('b_corB')::text)) = 2);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_corA'));
SELECT pg_temp.expect_error('corretor não consulta os números da roleta da gerência', 'SELECT public.manager_roulette_stats(current_date, current_date)');
SELECT pg_temp.expect_error('corretor não consulta o resumo de plantões da gerência', 'SELECT public.manager_duty_overview(current_date, current_date)');
SELECT pg_temp.back();

/* ----------------------------------------------------------------------------------- PLANTÃO DO DIA */
SELECT pg_temp.as_user(pg_temp.id('u_corA'));
SELECT pg_temp.expect_error('corretor A não lança o plantão do corretor B',
  format('INSERT INTO public.duty_attendance_reports (duty_date, location_id, shift, broker_id, had_service, created_by) VALUES (%L, %L, %L, %L, true, %L)',
    (SELECT hoje FROM ctx), 'loc-teste', 'afternoon', pg_temp.id('b_corB'), pg_temp.id('u_corA')));
SELECT pg_temp.expect_error('corretor A não lança plantão em que não está escalado',
  format('INSERT INTO public.duty_attendance_reports (duty_date, location_id, shift, broker_id, had_service, created_by) VALUES (%L, %L, %L, %L, true, %L)',
    (SELECT hoje FROM ctx), 'loc-teste', 'afternoon', pg_temp.id('b_corA'), pg_temp.id('u_corA')));
INSERT INTO public.duty_attendance_reports (duty_date, location_id, shift, broker_id, had_service, created_by)
  VALUES ((SELECT hoje FROM ctx), 'loc-teste', 'morning', pg_temp.id('b_corA'), true, pg_temp.id('u_corA'));
SELECT pg_temp.expect('corretor A lança o próprio plantão', (SELECT count(*) FROM public.duty_attendance_reports) = 1);
SELECT pg_temp.expect_error('atendimento com horário de outro dia é recusado',
  format('INSERT INTO public.duty_attendance_entries (report_id, attended_at, created_by) SELECT id, now() - interval ''3 days'', %L FROM public.duty_attendance_reports', pg_temp.id('u_corA')));
SELECT pg_temp.expect_error('lançar o mesmo plantão duas vezes é recusado',
  format('INSERT INTO public.duty_attendance_reports (duty_date, location_id, shift, broker_id, had_service, created_by) VALUES (%L, %L, %L, %L, true, %L)',
    (SELECT hoje FROM ctx), 'loc-teste', 'morning', pg_temp.id('b_corA'), pg_temp.id('u_corA')));
-- vários atendimentos no mesmo plantão
INSERT INTO public.duty_attendance_entries (report_id, client_label, interest, created_by)
  SELECT id, 'Cliente fictício 1', 'Apartamento 2 quartos', pg_temp.id('u_corA') FROM public.duty_attendance_reports;
INSERT INTO public.duty_attendance_entries (report_id, client_label, created_by)
  SELECT id, 'Cliente fictício 2', pg_temp.id('u_corA') FROM public.duty_attendance_reports;
INSERT INTO public.duty_attendance_entries (report_id, notes, created_by)
  SELECT id, 'Visita rápida', pg_temp.id('u_corA') FROM public.duty_attendance_reports;
SELECT pg_temp.expect('corretor A lança vários atendimentos em um plantão', (SELECT count(*) FROM public.duty_attendance_entries) = 3);
SELECT pg_temp.expect('corretor A edita um atendimento do dia',
  pg_temp.affected('UPDATE public.duty_attendance_entries SET client_label = ''Cliente editado'' WHERE client_label = ''Cliente fictício 1''') = 1);
SELECT pg_temp.expect('corretor A exclui um atendimento do dia',
  pg_temp.affected('DELETE FROM public.duty_attendance_entries WHERE notes = ''Visita rápida''') = 1);
SELECT pg_temp.expect_error('não dá para marcar "sem atendimento" com atendimentos lançados',
  'UPDATE public.duty_attendance_reports SET had_service = false');
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_corB'));
SELECT pg_temp.expect('corretor B não lê o relatório nem os atendimentos do corretor A',
  (SELECT count(*) FROM public.duty_attendance_reports) = 0 AND (SELECT count(*) FROM public.duty_attendance_entries) = 0);
SELECT pg_temp.expect('corretor B não consegue alterar o relatório do corretor A',
  pg_temp.affected('UPDATE public.duty_attendance_reports SET notes = ''invasão''') = 0);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gerA'));
SELECT pg_temp.expect('gerente A lê o relatório e os atendimentos da equipe',
  (SELECT count(*) FROM public.duty_attendance_reports) = 1 AND (SELECT count(*) FROM public.duty_attendance_entries) = 2);
SELECT pg_temp.expect('gerente A não altera o relatório do corretor',
  pg_temp.affected('UPDATE public.duty_attendance_reports SET notes = ''gerente''') = 0);
SELECT pg_temp.expect('resumo de plantões da gerência A: 1 plantão com atendimento e nenhum de outra equipe',
  (SELECT count(*) FROM jsonb_array_elements(public.manager_duty_overview((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'slots') s
     WHERE s ->> 'broker_id' = pg_temp.id('b_corA')::text AND s ->> 'status' = 'com_atendimento' AND (s ->> 'entries_count')::int = 2) = 1
  AND (SELECT count(*) FROM jsonb_array_elements(public.manager_duty_overview((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'slots') s
     WHERE s ->> 'broker_id' = pg_temp.id('b_corB')::text) = 0);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gerB'));
SELECT pg_temp.expect('gerente B não lê o relatório da equipe A', (SELECT count(*) FROM public.duty_attendance_reports) = 0);
SELECT pg_temp.expect('plantão de hoje ainda sem relatório fica agendado (não vira sem lançamento antes do dia acabar)',
  (SELECT count(*) FROM jsonb_array_elements(public.manager_duty_overview((SELECT hoje FROM ctx), (SELECT hoje FROM ctx)) -> 'slots') s
     WHERE s ->> 'broker_id' = pg_temp.id('b_corB')::text AND s ->> 'status' = 'agendado') = 1);
SELECT pg_temp.expect('plantão de ontem sem relatório aparece como sem lançamento para o gerente B',
  (SELECT count(*) FROM jsonb_array_elements(public.manager_duty_overview((SELECT hoje FROM ctx) - 1, (SELECT hoje FROM ctx) - 1) -> 'slots') s
     WHERE s ->> 'broker_id' = pg_temp.id('b_corB')::text AND s ->> 'status' = 'sem_lancamento') = 1);
SELECT pg_temp.back();

SELECT pg_temp.as_user(pg_temp.id('u_gestor'));
SELECT pg_temp.expect('gestor lê o relatório do plantão', (SELECT count(*) FROM public.duty_attendance_reports WHERE broker_id = pg_temp.id('b_corA')) = 1);
SELECT pg_temp.back();

-- relatório de outro dia não pode mais ser editado pelo corretor
SELECT pg_temp.as_user(pg_temp.id('u_corA'));
SELECT pg_temp.expect('a política de edição só vale no dia do plantão (condição da política)',
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'duty_attendance_reports' AND policyname = 'duty_reports_own_update' AND qual LIKE '%duty_date%'));
SELECT pg_temp.back();

ROLLBACK;
SELECT 'GERENCIAS OK' AS resultado;
