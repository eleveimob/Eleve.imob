
CREATE TABLE IF NOT EXISTS public.lead_distribution_queue (
  lead_id uuid PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  suggested_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','distribuido','automatico')),
  summary text CHECK (summary IS NULL OR char_length(summary) <= 600),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS lead_distribution_queue_status_idx ON public.lead_distribution_queue (status, created_at);
CREATE INDEX IF NOT EXISTS lead_distribution_queue_suggested_idx ON public.lead_distribution_queue (suggested_broker_id);
CREATE INDEX IF NOT EXISTS lead_distribution_queue_conversation_idx ON public.lead_distribution_queue (conversation_id);

CREATE TABLE IF NOT EXISTS public.lead_distribution_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  from_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  to_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  suggested_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  followed_roulette boolean NOT NULL,
  mode text NOT NULL CHECK (mode IN ('aceite_sugestao','escolha_manual','automatico','redistribuicao')),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 300),
  actor uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lead_distribution_audit_lead_idx ON public.lead_distribution_audit (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lead_distribution_audit_to_idx ON public.lead_distribution_audit (to_broker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lead_distribution_audit_from_idx ON public.lead_distribution_audit (from_broker_id);
CREATE INDEX IF NOT EXISTS lead_distribution_audit_suggested_idx ON public.lead_distribution_audit (suggested_broker_id);
CREATE INDEX IF NOT EXISTS lead_distribution_audit_actor_idx ON public.lead_distribution_audit (actor);

ALTER TABLE public.lead_distribution_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_distribution_audit ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.eleve_sees_lead_distribution()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.eleve_leads_director() OR public.eleve_role() = 'gerente', false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_sees_lead_distribution()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_sees_lead_distribution() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_sees_lead_distribution()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_sees_lead_distribution() TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS lead_distribution_queue_select ON public.lead_distribution_queue;
CREATE POLICY lead_distribution_queue_select ON public.lead_distribution_queue FOR SELECT TO authenticated
  USING (public.eleve_sees_lead_distribution());
DROP POLICY IF EXISTS lead_distribution_audit_select ON public.lead_distribution_audit;
CREATE POLICY lead_distribution_audit_select ON public.lead_distribution_audit FOR SELECT TO authenticated
  USING (public.eleve_sees_lead_distribution());
REVOKE ALL ON public.lead_distribution_queue, public.lead_distribution_audit FROM anon, PUBLIC;
GRANT SELECT ON public.lead_distribution_queue, public.lead_distribution_audit TO authenticated;

CREATE OR REPLACE FUNCTION public.nicole_next_broker()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.broker_id
  FROM public.attendance_days d
  JOIN public.attendance_entries e ON e.day_id = d.id
  JOIN public.brokers b ON b.id = e.broker_id AND b.active IS TRUE AND b.archived_at IS NULL
  WHERE d.attendance_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
    AND e.status = 'present' AND e.draw_order IS NOT NULL
  ORDER BY (
      SELECT count(*) FROM public.lead_distribution_audit a
      WHERE a.to_broker_id = e.broker_id AND a.mode <> 'redistribuicao'
        AND a.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')
    ), e.draw_order
  LIMIT 1;
$$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_next_broker()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_next_broker() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_next_broker()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_next_broker() TO authenticated, service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.nicole_distribution_queue()
RETURNS TABLE (lead_id uuid, name text, phone text, summary text, temperature text, property_code text, created_at timestamptz,
               minutes_waiting integer, suggested_broker_id uuid, suggested_broker_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE next_id uuid := public.nicole_next_broker();
BEGIN
  IF NOT public.eleve_sees_lead_distribution() THEN RAISE EXCEPTION 'Sem permissão para ver a fila de distribuição.' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT q.lead_id, l.name, l.phone, q.summary, l.temperature, l.property_code, q.created_at,
         (extract(epoch FROM (now() - q.created_at)) / 60)::integer,
         next_id, (SELECT b.name FROM public.brokers b WHERE b.id = next_id)
  FROM public.lead_distribution_queue q JOIN public.leads l ON l.id = q.lead_id
  WHERE q.status = 'pendente'
  ORDER BY q.created_at;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_distribution_queue()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_distribution_queue() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_distribution_queue()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_distribution_queue() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.distribute_nicole_lead(_lead_id uuid, _broker_id uuid, _reason text DEFAULT NULL, _confirmed boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  suggested uuid := public.nicole_next_broker();
  q public.lead_distribution_queue%ROWTYPE;
  old_owner uuid;
  target_name text;
  followed boolean;
  how text;
  clean_reason text := nullif(btrim(coalesce(_reason, '')), '');
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária distribuem leads.' USING ERRCODE = '42501'; END IF;
  SELECT b.name INTO target_name FROM public.brokers b WHERE b.id = _broker_id AND b.active IS TRUE AND b.archived_at IS NULL;
  IF target_name IS NULL THEN RAISE EXCEPTION 'Corretor não encontrado ou inativo.'; END IF;
  SELECT l.owner_broker_id INTO old_owner FROM public.leads l WHERE l.id = _lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead não encontrado.'; END IF;
  SELECT * INTO q FROM public.lead_distribution_queue WHERE lead_id = _lead_id;
  IF clean_reason IS NOT NULL AND char_length(clean_reason) > 300 THEN RAISE EXCEPTION 'O motivo pode ter no máximo 300 caracteres.'; END IF;
  followed := suggested IS NOT NULL AND _broker_id = suggested;
  IF NOT followed AND NOT coalesce(_confirmed, false) THEN
    RAISE EXCEPTION 'Confirmação necessária: a sugestão da roleta é %.', coalesce((SELECT b.name FROM public.brokers b WHERE b.id = suggested), 'ninguém (roleta vazia)') USING ERRCODE = 'P0001';
  END IF;
  IF old_owner IS NOT DISTINCT FROM _broker_id AND q.lead_id IS NULL THEN RAISE EXCEPTION 'O lead já está com %.', target_name; END IF;
  how := CASE WHEN q.status = 'pendente' THEN (CASE WHEN followed THEN 'aceite_sugestao' ELSE 'escolha_manual' END) ELSE 'redistribuicao' END;
  PERFORM set_config('eleve.lead_assign', 'on', true);
  UPDATE public.leads SET owner_broker_id = _broker_id, last_activity_at = now() WHERE id = _lead_id;
  UPDATE public.lead_distribution_queue SET status = 'distribuido', resolved_at = now() WHERE lead_id = _lead_id AND status = 'pendente';
  INSERT INTO public.lead_distribution_audit (lead_id, from_broker_id, to_broker_id, suggested_broker_id, followed_roulette, mode, reason, actor)
  VALUES (_lead_id, old_owner, _broker_id, suggested, followed, how, clean_reason, (SELECT auth.uid()));
  INSERT INTO public.lead_activities (lead_id, kind, body, actor)
  VALUES (_lead_id, 'assigned', 'Distribuído para ' || target_name || CASE WHEN followed THEN ' (seguiu a roleta)' ELSE ' (fora da sugestão da roleta)' END || coalesce(' — ' || clean_reason, '') || '.', (SELECT auth.uid()));
  RETURN _lead_id;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.distribute_nicole_lead(uuid, uuid, text, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.distribute_nicole_lead(uuid, uuid, text, boolean) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.distribute_nicole_lead(uuid, uuid, text, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.distribute_nicole_lead(uuid, uuid, text, boolean) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.nicole_auto_distribute_overdue()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; target uuid; done integer := 0;
BEGIN
  FOR r IN SELECT q.lead_id, l.owner_broker_id FROM public.lead_distribution_queue q JOIN public.leads l ON l.id = q.lead_id
           WHERE q.status = 'pendente' AND q.created_at < now() - interval '15 minutes' ORDER BY q.created_at LIMIT 50 LOOP
    target := public.nicole_next_broker();
    EXIT WHEN target IS NULL;
    PERFORM set_config('eleve.lead_assign', 'on', true);
    UPDATE public.leads SET owner_broker_id = target, last_activity_at = now() WHERE id = r.lead_id;
    UPDATE public.lead_distribution_queue SET status = 'automatico', resolved_at = now() WHERE lead_id = r.lead_id;
    INSERT INTO public.lead_distribution_audit (lead_id, from_broker_id, to_broker_id, suggested_broker_id, followed_roulette, mode, reason, actor)
    VALUES (r.lead_id, r.owner_broker_id, target, target, true, 'automatico', 'Ninguém distribuiu em 15 minutos; seguiu a roleta.', NULL);
    INSERT INTO public.lead_activities (lead_id, kind, body, actor)
    VALUES (r.lead_id, 'assigned', 'Distribuído automaticamente pela roleta (ninguém distribuiu em 15 minutos).', NULL);
    done := done + 1;
  END LOOP;
  RETURN done;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_auto_distribute_overdue()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_auto_distribute_overdue() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_auto_distribute_overdue()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_auto_distribute_overdue() TO service_role'; END IF; END $g$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'eleve-nicole-auto-distribute';
    PERFORM cron.schedule('eleve-nicole-auto-distribute', '*/5 * * * *', 'SELECT public.nicole_auto_distribute_overdue();');
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
