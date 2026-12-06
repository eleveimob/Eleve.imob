DO $g$ BEGIN IF to_regprocedure('public.nicole_next_broker()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_next_broker() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_next_broker()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_next_broker() TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.assign_leads(_lead_ids uuid[], _broker_id uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  target_name text;
  changed integer;
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária direcionam leads.'; END IF;
  IF _lead_ids IS NULL OR coalesce(array_length(_lead_ids, 1), 0) = 0 THEN RETURN 0; END IF;
  IF array_length(_lead_ids, 1) > 500 THEN RAISE EXCEPTION 'Direcione no máximo 500 leads por vez.'; END IF;
  IF _broker_id IS NOT NULL THEN
    SELECT b.name INTO target_name FROM public.brokers b WHERE b.id = _broker_id AND b.active IS TRUE AND b.archived_at IS NULL;
    IF target_name IS NULL THEN RAISE EXCEPTION 'Corretor não encontrado ou inativo.'; END IF;
  END IF;
  PERFORM set_config('eleve.lead_assign', 'on', true);
  WITH moved AS (
    UPDATE public.leads SET owner_broker_id = _broker_id, last_activity_at = now()
    WHERE id = ANY (_lead_ids) AND owner_broker_id IS DISTINCT FROM _broker_id
    RETURNING id
  ), resolved AS (
    UPDATE public.lead_distribution_queue q SET status = 'distribuido', resolved_at = now()
    WHERE q.lead_id IN (SELECT id FROM moved) AND q.status = 'pendente' AND _broker_id IS NOT NULL
    RETURNING 1
  ), logged AS (
    INSERT INTO public.lead_activities (lead_id, kind, body, actor)
    SELECT m.id, 'assigned', CASE WHEN _broker_id IS NULL THEN 'Responsável removido.' ELSE 'Direcionado a ' || target_name || '.' END, (SELECT auth.uid()) FROM moved m
    RETURNING 1
  )
  SELECT count(*)::integer INTO changed FROM moved;
  RETURN changed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.distribute_nicole_lead(_lead_id uuid, _broker_id uuid, _reason text DEFAULT NULL, _confirmed boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  suggested uuid := public.nicole_next_broker();
  q public.lead_distribution_queue%ROWTYPE;
  old_owner uuid;
  lead_stage text;
  lead_archived timestamptz;
  target_name text;
  followed boolean;
  how text;
  clean_reason text := nullif(btrim(coalesce(_reason, '')), '');
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária distribuem leads.' USING ERRCODE = '42501'; END IF;
  SELECT b.name INTO target_name FROM public.brokers b WHERE b.id = _broker_id AND b.active IS TRUE AND b.archived_at IS NULL;
  IF target_name IS NULL THEN RAISE EXCEPTION 'Corretor não encontrado ou inativo.'; END IF;
  SELECT l.owner_broker_id, l.stage, l.archived_at INTO old_owner, lead_stage, lead_archived FROM public.leads l WHERE l.id = _lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead não encontrado.'; END IF;
  IF lead_archived IS NOT NULL OR lead_stage IN ('won', 'lost') THEN RAISE EXCEPTION 'Lead arquivado, ganho ou perdido não é distribuído.'; END IF;
  IF old_owner IS NOT DISTINCT FROM _broker_id THEN RAISE EXCEPTION 'O lead já está com %.', target_name; END IF;
  SELECT * INTO q FROM public.lead_distribution_queue WHERE lead_id = _lead_id;
  IF clean_reason IS NOT NULL AND char_length(clean_reason) > 300 THEN RAISE EXCEPTION 'O motivo pode ter no máximo 300 caracteres.'; END IF;
  followed := suggested IS NOT NULL AND _broker_id = suggested;
  IF NOT followed AND NOT coalesce(_confirmed, false) THEN
    RAISE EXCEPTION 'Confirmação necessária: a sugestão da roleta é %.', coalesce((SELECT b.name FROM public.brokers b WHERE b.id = suggested), 'ninguém (roleta vazia)') USING ERRCODE = 'P0001';
  END IF;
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

CREATE OR REPLACE FUNCTION public.nicole_auto_distribute_overdue()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; target uuid; done integer := 0;
BEGIN
  FOR r IN SELECT q.lead_id FROM public.lead_distribution_queue q
           WHERE q.status = 'pendente' AND q.created_at < now() - interval '15 minutes' ORDER BY q.created_at LIMIT 50 LOOP
    target := public.nicole_next_broker();
    EXIT WHEN target IS NULL;
    -- Trava o lead e só age se continuar pendente e sem dono (outra pessoa pode ter distribuído nesse meio tempo).
    PERFORM 1 FROM public.leads l JOIN public.lead_distribution_queue q ON q.lead_id = l.id
      WHERE l.id = r.lead_id AND q.status = 'pendente' AND l.owner_broker_id IS NULL AND l.archived_at IS NULL FOR UPDATE OF l, q SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    PERFORM set_config('eleve.lead_assign', 'on', true);
    UPDATE public.leads SET owner_broker_id = target, last_activity_at = now() WHERE id = r.lead_id;
    UPDATE public.lead_distribution_queue SET status = 'automatico', resolved_at = now() WHERE lead_id = r.lead_id;
    INSERT INTO public.lead_distribution_audit (lead_id, from_broker_id, to_broker_id, suggested_broker_id, followed_roulette, mode, reason, actor)
    VALUES (r.lead_id, NULL, target, target, true, 'automatico', 'Ninguém distribuiu em 15 minutos; seguiu a roleta.', NULL);
    INSERT INTO public.lead_activities (lead_id, kind, body, actor)
    VALUES (r.lead_id, 'assigned', 'Distribuído automaticamente pela roleta (ninguém distribuiu em 15 minutos).', NULL);
    done := done + 1;
  END LOOP;
  -- Leads que já têm dono (direcionados por outro caminho) saem da fila.
  UPDATE public.lead_distribution_queue q SET status = 'distribuido', resolved_at = now()
    FROM public.leads l WHERE l.id = q.lead_id AND q.status = 'pendente' AND l.owner_broker_id IS NOT NULL;
  RETURN done;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_auto_distribute_overdue()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.nicole_auto_distribute_overdue() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.nicole_auto_distribute_overdue()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.nicole_auto_distribute_overdue() TO service_role'; END IF; END $g$;
