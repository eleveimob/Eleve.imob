-- Uso do sistema: dias de acesso, tempo ativo e logins de cada usuário. Só o Gestor e os desenvolvedores leem (pela função usage_overview).
-- Regras:
--  * cada aba aberta abre uma "sessão de presença"; o navegador manda um batimento por minuto com os segundos em que a pessoa esteve de fato
--    com a aba em foco e mexendo (o servidor limita cada batimento ao tempo realmente decorrido, para não inflar);
--  * o dia vale no horário de Brasília; o tempo é somado por dia em user_usage_daily;
--  * login = primeira vez que uma sessão de autenticação (session_id do token) aparece; entrar de novo gera outro login, recarregar a página não.
-- Ninguém lê estas tabelas direto (sem política, sem permissão de tabela): tudo passa pelas funções abaixo. Idempotente.
CREATE TABLE IF NOT EXISTS public.user_presence_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  device text
);
CREATE INDEX IF NOT EXISTS user_presence_sessions_user_idx ON public.user_presence_sessions (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.user_usage_daily (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  active_seconds integer NOT NULL DEFAULT 0 CHECK (active_seconds >= 0),
  sessions_count integer NOT NULL DEFAULT 0,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS public.user_login_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  auth_session_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  device text,
  UNIQUE (user_id, auth_session_id)
);
CREATE INDEX IF NOT EXISTS user_login_events_user_idx ON public.user_login_events (user_id, occurred_at DESC);

ALTER TABLE public.user_presence_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_usage_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_login_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_presence_sessions, public.user_usage_daily, public.user_login_events FROM PUBLIC, anon, authenticated;

-- Quem pode ver o uso: Gestor ou desenvolvedor com conta aprovada.
CREATE OR REPLACE FUNCTION public.can_view_usage()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.is_admin(), false) OR EXISTS (
    SELECT 1 FROM public.developer_access d JOIN public.profiles p ON p.id = d.user_id
    WHERE d.user_id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
  );
$$;
DO $g$ BEGIN IF to_regprocedure('public.can_view_usage()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_view_usage() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_view_usage()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_view_usage() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.presence_open(_device text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  sid uuid;
  auth_sid text := nullif(auth.jwt() ->> 'session_id', '');
  dev text := left(btrim(coalesce(_device, '')), 120);
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sessão expirada.' USING ERRCODE = '42501'; END IF;
  -- Só contas aprovadas contam; conta pendente ou recusada não deixa rastro.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND approved IS TRUE AND access_status = 'approved') THEN RETURN NULL; END IF;
  INSERT INTO public.user_presence_sessions (user_id, device) VALUES (me, nullif(dev, '')) RETURNING id INTO sid;
  INSERT INTO public.user_usage_daily (user_id, day, sessions_count) VALUES (me, today, 1)
    ON CONFLICT (user_id, day) DO UPDATE SET sessions_count = public.user_usage_daily.sessions_count + 1, last_seen_at = now();
  IF auth_sid IS NOT NULL THEN
    INSERT INTO public.user_login_events (user_id, auth_session_id, device) VALUES (me, auth_sid, nullif(dev, '')) ON CONFLICT DO NOTHING;
  END IF;
  RETURN sid;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.presence_open(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.presence_open(text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.presence_open(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.presence_open(text) TO authenticated'; END IF; END $g$;

-- Batimento: soma ao dia os segundos ativos, limitados ao tempo realmente passado desde o último batimento (+5 s de folga) e a 120 s.
CREATE OR REPLACE FUNCTION public.presence_beat(_session uuid, _active_seconds integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  s public.user_presence_sessions%ROWTYPE;
  add_s integer;
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF me IS NULL THEN RETURN; END IF;
  SELECT * INTO s FROM public.user_presence_sessions WHERE id = _session AND user_id = me FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  add_s := greatest(0, least(coalesce(_active_seconds, 0), 120, floor(extract(epoch FROM now() - s.last_seen_at))::integer + 5));
  UPDATE public.user_presence_sessions SET last_seen_at = now() WHERE id = s.id;
  INSERT INTO public.user_usage_daily (user_id, day, active_seconds, sessions_count) VALUES (me, today, add_s, 0)
    ON CONFLICT (user_id, day) DO UPDATE SET active_seconds = public.user_usage_daily.active_seconds + add_s, last_seen_at = now();
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.presence_beat(uuid, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.presence_beat(uuid, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.presence_beat(uuid, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.presence_beat(uuid, integer) TO authenticated'; END IF; END $g$;

-- Resumo por usuário no período (últimos _days dias, contando hoje). Todos os usuários aprovados aparecem, mesmo sem acesso.
CREATE OR REPLACE FUNCTION public.usage_overview(_days integer DEFAULT 30)
RETURNS TABLE (user_id uuid, full_name text, email text, role text, days_active integer, active_seconds bigint, sessions integer, logins integer, last_login_at timestamptz, last_seen_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  since date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(_days, 30), 3650)) - 1);
BEGIN
  IF NOT public.can_view_usage() THEN RAISE EXCEPTION 'Sem permissão para ver o uso do sistema.' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.email,
         CASE WHEN EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin') THEN 'gestor' ELSE coalesce(p.assigned_role, 'corretor') END,
         coalesce((SELECT count(*)::integer FROM public.user_usage_daily d WHERE d.user_id = p.id AND d.day >= since), 0),
         coalesce((SELECT sum(d.active_seconds) FROM public.user_usage_daily d WHERE d.user_id = p.id AND d.day >= since), 0)::bigint,
         coalesce((SELECT sum(d.sessions_count)::integer FROM public.user_usage_daily d WHERE d.user_id = p.id AND d.day >= since), 0),
         coalesce((SELECT count(*)::integer FROM public.user_login_events l WHERE l.user_id = p.id AND (l.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date >= since), 0),
         (SELECT max(l.occurred_at) FROM public.user_login_events l WHERE l.user_id = p.id),
         (SELECT max(d.last_seen_at) FROM public.user_usage_daily d WHERE d.user_id = p.id)
  FROM public.profiles p
  WHERE p.approved IS TRUE AND p.access_status = 'approved'
  ORDER BY 6 DESC, 2;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.usage_overview(integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.usage_overview(integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.usage_overview(integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.usage_overview(integer) TO authenticated'; END IF; END $g$;

-- Detalhe de um usuário: tempo por dia e os últimos logins.
CREATE OR REPLACE FUNCTION public.usage_user_detail(_user uuid, _days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  since date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(_days, 30), 3650)) - 1);
BEGIN
  IF NOT public.can_view_usage() THEN RAISE EXCEPTION 'Sem permissão para ver o uso do sistema.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'days', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d.day, 'active_seconds', d.active_seconds, 'sessions', d.sessions_count, 'first_seen_at', d.first_seen_at, 'last_seen_at', d.last_seen_at) ORDER BY d.day DESC)
                      FROM public.user_usage_daily d WHERE d.user_id = _user AND d.day >= since), '[]'::jsonb),
    'logins', coalesce((SELECT jsonb_agg(jsonb_build_object('occurred_at', x.occurred_at, 'device', x.device) ORDER BY x.occurred_at DESC)
                         FROM (SELECT l.occurred_at, l.device FROM public.user_login_events l WHERE l.user_id = _user ORDER BY l.occurred_at DESC LIMIT 100) x), '[]'::jsonb)
  );
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.usage_user_detail(uuid, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.usage_user_detail(uuid, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.usage_user_detail(uuid, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.usage_user_detail(uuid, integer) TO authenticated'; END IF; END $g$;
