-- Equipes de gerência: o gestor monta equipes e atribui um gerente a cada uma.
-- O gerente enxerga apenas os corretores da própria equipe, por funções (RPC) que checam o vínculo;
-- as políticas das tabelas de vendas, propostas e captações continuam como estavam.

CREATE TABLE IF NOT EXISTS public.management_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  manager_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Um corretor pertence a uma única equipe.
CREATE TABLE IF NOT EXISTS public.management_team_members (
  team_id uuid NOT NULL REFERENCES public.management_teams(id) ON DELETE CASCADE,
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, broker_id),
  UNIQUE (broker_id)
);
CREATE INDEX IF NOT EXISTS management_teams_manager_idx ON public.management_teams (manager_broker_id);

ALTER TABLE public.management_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.management_team_members ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.eleve_is_gestor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles r JOIN public.profiles p ON p.id = r.user_id
    WHERE r.user_id = (SELECT auth.uid()) AND r.role = 'admin'
      AND p.approved IS TRUE AND p.access_status = 'approved'
  );
$function$;

-- Corretor vinculado à conta aprovada (qualquer cargo; o gerente também é um corretor cadastrado).
CREATE OR REPLACE FUNCTION public.eleve_my_broker_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p.broker_id FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved' LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.eleve_manages_broker(_broker_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT public.eleve_is_gestor() OR EXISTS (
    SELECT 1 FROM public.management_teams t
    JOIN public.management_team_members m ON m.team_id = t.id
    WHERE t.active AND m.broker_id = _broker_id
      AND t.manager_broker_id IS NOT NULL AND t.manager_broker_id = public.eleve_my_broker_id()
  );
$function$;

CREATE OR REPLACE FUNCTION public.eleve_manages_team(_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT public.eleve_is_gestor() OR EXISTS (
    SELECT 1 FROM public.management_teams t
    WHERE t.id = _team_id AND t.active AND t.manager_broker_id IS NOT NULL AND t.manager_broker_id = public.eleve_my_broker_id()
  );
$function$;

DO $g$ BEGIN IF to_regprocedure('public.eleve_is_gestor()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_is_gestor() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_my_broker_id()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_my_broker_id() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_manages_broker(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_manages_broker(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_manages_team(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_manages_team(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_is_gestor()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_is_gestor() TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_my_broker_id()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_my_broker_id() TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_manages_broker(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_manages_broker(uuid) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_manages_team(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_manages_team(uuid) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "eleve_gestor_teams_all" ON public.management_teams;
CREATE POLICY "eleve_gestor_teams_all" ON public.management_teams FOR ALL TO authenticated
USING (public.eleve_is_gestor()) WITH CHECK (public.eleve_is_gestor());
DROP POLICY IF EXISTS "eleve_manager_teams_read" ON public.management_teams;
CREATE POLICY "eleve_manager_teams_read" ON public.management_teams FOR SELECT TO authenticated
USING (public.eleve_manages_team(id));

DROP POLICY IF EXISTS "eleve_gestor_team_members_all" ON public.management_team_members;
CREATE POLICY "eleve_gestor_team_members_all" ON public.management_team_members FOR ALL TO authenticated
USING (public.eleve_is_gestor()) WITH CHECK (public.eleve_is_gestor());
DROP POLICY IF EXISTS "eleve_manager_team_members_read" ON public.management_team_members;
CREATE POLICY "eleve_manager_team_members_read" ON public.management_team_members FOR SELECT TO authenticated
USING (public.eleve_manages_team(team_id));

-- Resumo do mês de cada corretor das equipes visíveis ao usuário (todas, para o gestor; as próprias, para o gerente).
CREATE OR REPLACE FUNCTION public.manager_team_overview(_year integer, _month integer)
RETURNS TABLE (
  team_id uuid, team_name text, manager_broker_id uuid, manager_name text,
  broker_id uuid, broker_name text, photo_url text,
  sales_count integer, sales_value numeric,
  proposals_count integer, proposals_value numeric,
  captures_count integer, captures_value numeric,
  presence_days integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH period AS (
    SELECT make_date(_year, _month, 1) AS d0, (make_date(_year, _month, 1) + interval '1 month')::date AS d1
  ), scope AS (
    SELECT t.id AS team_id, t.name AS team_name, t.manager_broker_id, mg.name AS manager_name,
           b.id AS broker_id, b.name AS broker_name, b.photo_url
    FROM public.management_teams t
    JOIN public.management_team_members m ON m.team_id = t.id
    JOIN public.brokers b ON b.id = m.broker_id
    LEFT JOIN public.brokers mg ON mg.id = t.manager_broker_id
    WHERE t.active AND public.eleve_manages_team(t.id)
  )
  SELECT s.team_id, s.team_name, s.manager_broker_id, s.manager_name, s.broker_id, s.broker_name, s.photo_url,
    COALESCE((SELECT count(*) FROM public.sales x, period p WHERE x.status = 'signed' AND x.sale_date >= p.d0 AND x.sale_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0)::integer,
    COALESCE((SELECT sum(x.sale_value * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.sales x, period p WHERE x.status = 'signed' AND x.sale_date >= p.d0 AND x.sale_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.purchase_proposals x, period p WHERE x.proposal_date >= p.d0 AND x.proposal_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0)::integer,
    COALESCE((SELECT sum(COALESCE(x.offered_value, 0) * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.purchase_proposals x, period p WHERE x.proposal_date >= p.d0 AND x.proposal_date < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.property_captures x, period p WHERE x.captured_at >= p.d0 AND x.captured_at < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id OR s.broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), 0)::integer,
    COALESCE((SELECT sum(x.property_value * CASE WHEN x.is_fifty THEN 0.5 ELSE 1 END) FROM public.property_captures x, period p WHERE x.captured_at >= p.d0 AND x.captured_at < p.d1 AND (x.broker_id = s.broker_id OR x.fifty_broker_id = s.broker_id)), 0),
    COALESCE((SELECT count(*) FROM public.attendance_entries e JOIN public.attendance_days d ON d.id = e.day_id, period p WHERE e.broker_id = s.broker_id AND e.status <> 'absent' AND d.attendance_date >= p.d0 AND d.attendance_date < p.d1), 0)::integer
  FROM scope s
  ORDER BY s.team_name, s.broker_name;
$function$;

-- Vendas, propostas e captações de um corretor da equipe (o gerente só abre corretores do próprio time).
CREATE OR REPLACE FUNCTION public.manager_broker_detail(_broker_id uuid, _year integer, _month integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  d0 date := make_date(_year, _month, 1);
  d1 date := (make_date(_year, _month, 1) + interval '1 month')::date;
  result jsonb;
BEGIN
  IF NOT public.eleve_manages_broker(_broker_id) THEN
    RAISE EXCEPTION 'Você não gerencia este corretor.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'broker', (SELECT jsonb_build_object('id', b.id, 'name', b.name, 'photo_url', b.photo_url) FROM public.brokers b WHERE b.id = _broker_id),
    'sales', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'sale_date', x.sale_date, 'sale_value', x.sale_value, 'status', x.status, 'is_fifty', x.is_fifty, 'buyer_name', x.buyer_name) ORDER BY x.sale_date DESC)
      FROM public.sales x WHERE x.sale_date >= d0 AND x.sale_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'proposal_date', x.proposal_date, 'offered_value', x.offered_value, 'asking_value', x.asking_value, 'status', x.status, 'buyer_name', x.buyer_name, 'is_fifty', x.is_fifty) ORDER BY x.proposal_date DESC)
      FROM public.purchase_proposals x WHERE x.proposal_date >= d0 AND x.proposal_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'captured_at', x.captured_at, 'property_value', x.property_value, 'is_fifty', x.is_fifty) ORDER BY x.captured_at DESC)
      FROM public.property_captures x WHERE x.captured_at >= d0 AND x.captured_at < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id OR _broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$function$;

-- Roleta do dia restrita aos corretores das equipes visíveis ao usuário.
CREATE OR REPLACE FUNCTION public.manager_team_attendance(_date date)
RETURNS TABLE (team_id uuid, broker_id uuid, broker_name text, photo_url text, draw_order integer, status text, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT t.id, b.id, b.name, b.photo_url, e.draw_order, e.status::text, e.updated_at
  FROM public.management_teams t
  JOIN public.management_team_members m ON m.team_id = t.id
  JOIN public.brokers b ON b.id = m.broker_id
  JOIN public.attendance_days d ON d.attendance_date = _date
  JOIN public.attendance_entries e ON e.day_id = d.id AND e.broker_id = b.id
  WHERE t.active AND public.eleve_manages_team(t.id)
  ORDER BY e.draw_order NULLS LAST, b.name;
$function$;

DO $g$ BEGIN IF to_regprocedure('public.manager_team_overview(integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_team_overview(integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_broker_detail(uuid, integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_broker_detail(uuid, integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_team_attendance(date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_team_attendance(date) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_team_overview(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_team_overview(integer, integer) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_broker_detail(uuid, integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_broker_detail(uuid, integer, integer) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_team_attendance(date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_team_attendance(date) TO authenticated'; END IF; END $g$;
