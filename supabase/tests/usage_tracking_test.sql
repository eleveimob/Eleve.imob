-- Uso do sistema: só Gestor e desenvolvedor leem; o tempo é limitado ao que realmente passou; login conta uma vez por sessão de autenticação.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK. Rode DEPOIS de 20261112190000_usage_tracking.sql. A última linha deve ser USAGE TRACKING OK.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid, _sid text DEFAULT 'sess-1') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated', 'session_id', _sid)::text, true);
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
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d1','authenticated','authenticated','dev@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000e9','authenticated','authenticated','pend@teste.invalid');
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', full_name='Gestor Teste' WHERE id='00000000-0000-4000-8000-0000000000a0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', full_name='Cor A' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', full_name='Cor B' WHERE id='00000000-0000-4000-8000-0000000000b2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', full_name='Dev Teste' WHERE id='00000000-0000-4000-8000-0000000000d1';
UPDATE public.profiles SET approved=false, access_status='pending', full_name='Pendente' WHERE id='00000000-0000-4000-8000-0000000000e9';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000a0','admin');
INSERT INTO public.developer_access (user_id, mode_on, base_admin) VALUES ('00000000-0000-4000-8000-0000000000d1', false, false);

-- Corretor A abre duas abas na mesma sessão de login e depois entra de novo (outra sessão de autenticação)
CREATE TEMP TABLE s1 (id uuid);
CREATE TEMP TABLE s2 (id uuid);
GRANT ALL ON s1, s2 TO authenticated;
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2', 'sess-1');
INSERT INTO s1 SELECT public.presence_open('Chrome · Windows');
INSERT INTO s2 SELECT public.presence_open('Chrome · Windows');
SELECT public.presence_beat((SELECT id FROM s1), 100);
RESET ROLE;
SELECT pg_temp.expect('batimento imediato é limitado ao tempo que passou (no máximo 5 s)', pg_temp.n('SELECT active_seconds FROM public.user_usage_daily WHERE user_id = ''00000000-0000-4000-8000-0000000000a2''') <= 5);
UPDATE public.user_presence_sessions SET last_seen_at = now() - interval '60 seconds' WHERE id = (SELECT id FROM s1);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2', 'sess-1');
SELECT public.presence_beat((SELECT id FROM s1), 60);
SELECT public.presence_beat((SELECT id FROM s1), 9999);
RESET ROLE;
SELECT pg_temp.expect('tempo somado fica entre 60 e 75 s (60 reais + folga, nunca 9999)', pg_temp.n('SELECT active_seconds FROM public.user_usage_daily WHERE user_id = ''00000000-0000-4000-8000-0000000000a2''') BETWEEN 60 AND 75);
SELECT pg_temp.expect('duas abas na mesma sessão de login = 1 login e 2 sessões no dia', pg_temp.n('SELECT count(*) FROM public.user_login_events WHERE user_id = ''00000000-0000-4000-8000-0000000000a2''') = 1 AND pg_temp.n('SELECT sessions_count FROM public.user_usage_daily WHERE user_id = ''00000000-0000-4000-8000-0000000000a2''') = 2);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2', 'sess-2');
SELECT public.presence_open('Safari · iPhone');
RESET ROLE;
SELECT pg_temp.expect('entrar de novo (outra sessão de autenticação) gera um segundo login', pg_temp.n('SELECT count(*) FROM public.user_login_events WHERE user_id = ''00000000-0000-4000-8000-0000000000a2''') = 2);

-- O corretor B não mexe na sessão do A
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2', 'sess-b');
SELECT public.presence_beat((SELECT id FROM s2), 100);
RESET ROLE;
SELECT pg_temp.expect('batimento em sessão de outra pessoa não conta', pg_temp.n('SELECT count(*) FROM public.user_usage_daily WHERE user_id = ''00000000-0000-4000-8000-0000000000b2''') = 0);

-- Conta pendente não deixa rastro
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000e9', 'sess-p');
SELECT pg_temp.expect('conta pendente não abre sessão', public.presence_open('x') IS NULL);
RESET ROLE;

-- Quem pode ler
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2', 'sess-b');
SELECT pg_temp.expect_error('corretor comum NÃO lê o resumo de uso', 'SELECT * FROM public.usage_overview(30)');
SELECT pg_temp.expect_error('corretor comum NÃO lê o detalhe de outro usuário', 'SELECT public.usage_user_detail(''00000000-0000-4000-8000-0000000000a2'', 30)');
SELECT pg_temp.expect_error('corretor NÃO lê a tabela direto', 'SELECT * FROM public.user_usage_daily');
SELECT pg_temp.expect_error('corretor NÃO lê os logins direto', 'SELECT * FROM public.user_login_events');
SELECT pg_temp.expect_error('corretor NÃO grava direto', 'INSERT INTO public.user_usage_daily (user_id, day, active_seconds) VALUES (''00000000-0000-4000-8000-0000000000b2'', current_date, 99999)');
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0', 'sess-g');
SELECT pg_temp.expect('gestor vê o corretor A com 1 dia, 2 logins e o tempo', (SELECT days_active = 1 AND logins = 2 AND active_seconds BETWEEN 60 AND 75 AND role = 'corretor' FROM public.usage_overview(30) WHERE user_id = '00000000-0000-4000-8000-0000000000a2'));
SELECT pg_temp.expect('quem nunca acessou aparece com zero', (SELECT days_active = 0 AND active_seconds = 0 AND last_login_at IS NULL FROM public.usage_overview(30) WHERE user_id = '00000000-0000-4000-8000-0000000000b2'));
SELECT pg_temp.expect('conta pendente não aparece na lista', NOT EXISTS (SELECT 1 FROM public.usage_overview(30) WHERE user_id = '00000000-0000-4000-8000-0000000000e9'));
SELECT pg_temp.expect('o gestor aparece com o papel gestor', (SELECT role = 'gestor' FROM public.usage_overview(30) WHERE user_id = '00000000-0000-4000-8000-0000000000a0'));
SELECT pg_temp.expect('detalhe traz o dia e os 2 logins', (SELECT jsonb_array_length(d -> 'days') = 1 AND jsonb_array_length(d -> 'logins') = 2 FROM (SELECT public.usage_user_detail('00000000-0000-4000-8000-0000000000a2', 30) AS d) x));
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d1', 'sess-d');
SELECT pg_temp.expect('desenvolvedor (sem ser gestor) lê o resumo', (SELECT count(*) > 0 FROM public.usage_overview(30)));
RESET ROLE;

SELECT 'USAGE TRACKING OK' AS resultado;
ROLLBACK;
