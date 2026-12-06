-- Resumo do atendimento de leads (dashboard no fim da página Controle de Leads). Números definidos em docs/LEADS_DASHBOARD.md;
-- a implementação de referência em TypeScript (src/lib/leadDashboard.ts) dá os mesmos números e um teste compara as duas.
-- lead_dashboard é SECURITY INVOKER: o RLS de leads, lead_activities, whatsapp_conversations e duty_attendance_* decide o que cada pessoa enxerga
-- (corretor: só os seus e os de Fifty; Gestor: todos, com filtro opcional por corretor; Gerente, Secretária e Jurídico: nada).
-- O contador da roleta usa um ajudante SECURITY DEFINER porque attendance_entries não é legível pelo corretor; ele só devolve o número do próprio corretor (ou, para o Gestor, o que ele pedir).
-- Datas no fuso de São Paulo. Idempotente.

CREATE OR REPLACE FUNCTION public.lead_dashboard_roulette(_from date, _to date, _broker uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE director boolean := coalesce(public.eleve_leads_director(), false); me uuid := public.eleve_approved_broker_id(); eff uuid;
BEGIN
  IF NOT (director OR me IS NOT NULL) THEN RETURN jsonb_build_object('days', 0, 'service_days', 0); END IF;
  eff := CASE WHEN director THEN _broker ELSE me END;
  RETURN (SELECT jsonb_build_object('days', count(*) FILTER (WHERE e.status <> 'absent'), 'service_days', count(*) FILTER (WHERE e.status = 'service'))
          FROM public.attendance_entries e JOIN public.attendance_days d ON d.id = e.day_id
          WHERE d.attendance_date BETWEEN _from AND _to AND (eff IS NULL OR e.broker_id = eff));
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.lead_dashboard_roulette(date, date, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.lead_dashboard_roulette(date, date, uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.lead_dashboard_roulette(date, date, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.lead_dashboard_roulette(date, date, uuid) TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.lead_dashboard(_from date, _to date, _broker uuid DEFAULT NULL, _by text DEFAULT 'day', _now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  tz constant text := 'America/Sao_Paulo';
  director boolean := coalesce(public.eleve_leads_director(), false);
  me uuid := public.eleve_approved_broker_id();
  eff uuid;
  result jsonb;
BEGIN
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION 'Período inválido.'; END IF;
  IF _by NOT IN ('day', 'month') THEN RAISE EXCEPTION 'Agrupamento inválido.'; END IF;
  IF NOT (director OR me IS NOT NULL) THEN RAISE EXCEPTION 'Sem acesso ao resumo de leads.' USING ERRCODE = '42501'; END IF;
  eff := CASE WHEN director THEN _broker ELSE NULL END;   -- quem não é Gestor não filtra por outro corretor; o RLS já limita aos seus leads

  WITH l AS MATERIALIZED (
    SELECT x.id, x.created_at, x.first_contact_at, x.last_activity_at, x.updated_at, x.stage, x.source, x.temperature, x.transaction, x.property_price, x.next_action_at,
           x.archived_at, x.archived_reason, x.owner_broker_id, x.tags,
           (x.created_at AT TIME ZONE tz)::date AS d, extract(hour FROM x.created_at AT TIME ZONE tz)::int AS h, extract(dow FROM x.created_at AT TIME ZONE tz)::int AS dow,
           CASE WHEN x.first_contact_at IS NOT NULL AND x.first_contact_at >= x.created_at THEN extract(epoch FROM (x.first_contact_at - x.created_at)) / 60.0 END AS resp_min
    FROM public.leads x
    WHERE (x.created_at AT TIME ZONE tz)::date BETWEEN _from AND _to
      AND (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))
  ),
  visible AS MATERIALIZED (
    SELECT x.id, x.owner_broker_id, x.first_contact_at, x.fifty_broker_ids FROM public.leads x
    WHERE (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))
  ),
  resp AS (SELECT resp_min FROM l WHERE archived_at IS NULL AND resp_min IS NOT NULL),
  active_open AS (SELECT * FROM l WHERE archived_at IS NULL AND stage NOT IN ('won', 'lost')),
  m AS (
    SELECT count(*) FILTER (WHERE archived_at IS NULL) AS total,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'new' AND first_contact_at IS NULL) AS unattended,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'won') AS won,
           count(*) FILTER (WHERE archived_at IS NOT NULL) AS archived,
           count(*) FILTER (WHERE archived_at IS NULL AND stage NOT IN ('won', 'lost') AND next_action_at IS NOT NULL AND next_action_at < _now) AS overdue,
           count(*) FILTER (WHERE archived_at IS NULL AND stage NOT IN ('won', 'lost')
                              AND floor(greatest(0, extract(epoch FROM (_now - coalesce(last_activity_at, updated_at, created_at)))) / 86400) >= 3) AS inactive,
           coalesce(sum(coalesce(property_price, 0)) FILTER (WHERE archived_at IS NULL AND stage NOT IN ('won', 'lost')), 0) AS pipeline_value,
           coalesce(sum(coalesce(property_price, 0)) FILTER (WHERE archived_at IS NULL AND stage IN ('visit', 'proposal')), 0) AS negotiating_value,
           coalesce(sum(coalesce(property_price, 0)) FILTER (WHERE archived_at IS NULL AND stage = 'won'), 0) AS won_value,
           count(*) AS received,
           count(*) FILTER (WHERE first_contact_at IS NOT NULL) AS attended,
           count(*) FILTER (WHERE first_contact_at IS NOT NULL OR stage IN ('contacted', 'visit', 'proposal', 'won')) AS reached_contacted,
           count(*) FILTER (WHERE stage IN ('visit', 'proposal', 'won')) AS reached_visit,
           count(*) FILTER (WHERE stage IN ('proposal', 'won')) AS reached_proposal,
           count(*) FILTER (WHERE stage = 'won') AS reached_won,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'new') AS st_new,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'contacted') AS st_contacted,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'visit') AS st_visit,
           count(*) FILTER (WHERE archived_at IS NULL AND stage = 'proposal') AS st_proposal,
           count(*) FILTER (WHERE stage = 'lost') AS st_lost,
           count(*) FILTER (WHERE temperature = 'baixa') AS t_baixa, count(*) FILTER (WHERE temperature = 'media') AS t_media, count(*) FILTER (WHERE temperature = 'alta') AS t_alta,
           count(*) FILTER (WHERE temperature IS NULL) AS t_none,
           count(*) FILTER (WHERE transaction = 'venda') AS tx_venda, count(*) FILTER (WHERE transaction = 'aluguel') AS tx_aluguel, count(*) FILTER (WHERE transaction IS NULL) AS tx_none,
           count(*) FILTER (WHERE source = 'whatsapp' AND 'Bot WhatsApp' = ANY (tags)) AS nicole_leads
    FROM l
  ),
  convs AS (
    SELECT count(*) AS n, count(*) FILTER (WHERE c.handed_off_at IS NOT NULL) AS handed
    FROM public.whatsapp_conversations c
    WHERE (c.created_at AT TIME ZONE tz)::date BETWEEN _from AND _to
      AND (eff IS NULL OR c.lead_id IN (SELECT id FROM visible))
  ),
  duty AS (
    SELECT count(*) AS entries FROM public.duty_attendance_entries e JOIN public.duty_attendance_reports r ON r.id = e.report_id
    WHERE (e.attended_at AT TIME ZONE tz)::date BETWEEN _from AND _to AND (eff IS NULL OR r.broker_id = eff) AND (director OR r.broker_id = me)
  ),
  duty_reports AS (
    SELECT count(*) FILTER (WHERE r.had_service) AS with_service, count(*) AS reports FROM public.duty_attendance_reports r
    WHERE r.duty_date BETWEEN _from AND _to AND (eff IS NULL OR r.broker_id = eff) AND (director OR r.broker_id = me)
  ),
  acts AS (
    SELECT count(*) AS interactions, count(DISTINCT a.lead_id) FILTER (WHERE a.kind = 'visit') AS visit_leads,
           count(*) FILTER (WHERE a.kind = 'visit') AS visit_acts
    FROM public.lead_activities a
    WHERE a.kind IN ('call', 'whatsapp', 'email', 'visit', 'meeting', 'contact')
      AND (coalesce(a.occurred_at, a.created_at) AT TIME ZONE tz)::date BETWEEN _from AND _to
      AND a.lead_id IN (SELECT id FROM visible)
  ),
  first_contacts AS (SELECT count(*) AS n FROM visible v WHERE (v.first_contact_at AT TIME ZONE tz)::date BETWEEN _from AND _to),
  props AS (
    SELECT count(*) AS n, coalesce(sum(p.offered_value), 0) AS offered FROM public.purchase_proposals p
    WHERE p.lead_id IN (SELECT id FROM visible) AND p.proposal_date BETWEEN _from AND _to
  ),
  src AS (SELECT source, count(*) AS n, count(*) FILTER (WHERE archived_at IS NULL AND stage = 'won') AS won FROM l GROUP BY source),
  best AS (SELECT source, n, won, won::numeric / n AS rate FROM src WHERE n >= 3 AND won > 0 ORDER BY won::numeric / n DESC, n DESC, source LIMIT 1),
  loss AS (SELECT coalesce(nullif(btrim(archived_reason), ''), 'Sem motivo informado') AS reason, count(*) AS n FROM l WHERE archived_at IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6),
  heat AS (SELECT dow, h, count(*) AS n FROM l GROUP BY dow, h),
  buckets AS (
    SELECT CASE WHEN _by = 'month' THEN date_trunc('month', gs)::date ELSE gs::date END AS bucket
    FROM generate_series(_from::timestamp, _to::timestamp, interval '1 day') gs GROUP BY 1
  ),
  trend AS (
    SELECT b.bucket,
           (SELECT count(*) FROM l WHERE CASE WHEN _by = 'month' THEN date_trunc('month', l.d)::date ELSE l.d END = b.bucket) AS received,
           (SELECT count(*) FROM visible v WHERE (v.first_contact_at AT TIME ZONE tz)::date BETWEEN _from AND _to
              AND CASE WHEN _by = 'month' THEN date_trunc('month', (v.first_contact_at AT TIME ZONE tz)::date)::date ELSE (v.first_contact_at AT TIME ZONE tz)::date END = b.bucket) AS first_contacts
    FROM buckets b
  ),
  brokers_tbl AS (
    SELECT l.owner_broker_id AS broker_id, count(*) AS received, count(*) FILTER (WHERE l.first_contact_at IS NOT NULL) AS attended,
           count(*) FILTER (WHERE l.archived_at IS NULL AND l.stage = 'won') AS won,
           (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY z.resp_min))::numeric) FROM l z WHERE z.owner_broker_id IS NOT DISTINCT FROM l.owner_broker_id AND z.archived_at IS NULL AND z.resp_min IS NOT NULL) AS median_response
    FROM l GROUP BY l.owner_broker_id
  )
  SELECT jsonb_build_object(
    'range', jsonb_build_object('from', _from, 'to', _to),
    'metrics', jsonb_build_object(
      'total', m.total, 'unattended', m.unattended, 'won', m.won, 'archived', m.archived,
      'conversion', CASE WHEN m.won + m.archived = 0 THEN 0 ELSE floor((200 * m.won + (m.won + m.archived))::numeric / (2 * (m.won + m.archived))) END,
      'avg_response_minutes', (SELECT round(avg(resp_min)) FROM resp), 'overdue', m.overdue, 'inactive', m.inactive, 'pipeline_value', m.pipeline_value),
    'received', m.received,
    'by_source', coalesce((SELECT jsonb_object_agg(source, n) FROM src), '{}'::jsonb),
    'attendance', jsonb_build_object(
      'first_contacts', (SELECT n FROM first_contacts), 'attended_of_received', m.attended,
      'rate', CASE WHEN m.received = 0 THEN 0 ELSE floor((200 * m.attended + m.received)::numeric / (2 * m.received)) END,
      'interactions', (SELECT interactions FROM acts),
      'response', jsonb_build_object('n', (SELECT count(*) FROM resp), 'avg', (SELECT round(avg(resp_min)) FROM resp), 'median', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY resp_min))::numeric) FROM resp))),
    'pending', jsonb_build_object('unattended', m.unattended, 'overdue', m.overdue, 'inactive', m.inactive),
    'funnel', jsonb_build_object(
      'stages', jsonb_build_object('new', m.st_new, 'contacted', m.st_contacted, 'visit', m.st_visit, 'proposal', m.st_proposal, 'won', m.won, 'lost', m.st_lost, 'archived', m.archived),
      'reached', jsonb_build_object('contacted', m.reached_contacted, 'visit', m.reached_visit, 'proposal', m.reached_proposal, 'won', m.reached_won),
      'conversion', jsonb_build_object(
        'contacted', CASE WHEN m.received = 0 THEN 0 ELSE floor((200 * m.reached_contacted + m.received)::numeric / (2 * m.received)) END,
        'visit', CASE WHEN m.reached_contacted = 0 THEN 0 ELSE floor((200 * m.reached_visit + m.reached_contacted)::numeric / (2 * m.reached_contacted)) END,
        'proposal', CASE WHEN m.reached_visit = 0 THEN 0 ELSE floor((200 * m.reached_proposal + m.reached_visit)::numeric / (2 * m.reached_visit)) END,
        'won', CASE WHEN m.reached_proposal = 0 THEN 0 ELSE floor((200 * m.reached_won + m.reached_proposal)::numeric / (2 * m.reached_proposal)) END,
        'overall', CASE WHEN m.received = 0 THEN 0 ELSE floor((200 * m.reached_won + m.received)::numeric / (2 * m.received)) END)),
    'loss_reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', reason, 'n', n) ORDER BY n DESC, reason) FROM loss), '[]'::jsonb),
    'visits', jsonb_build_object('leads', (SELECT visit_leads FROM acts), 'activities', (SELECT visit_acts FROM acts)),
    'proposals', jsonb_build_object('count', (SELECT n FROM props), 'offered_value', (SELECT offered FROM props)),
    'values', jsonb_build_object('negotiating', m.negotiating_value, 'won', m.won_value),
    'profile', jsonb_build_object(
      'temperature', jsonb_build_object('baixa', m.t_baixa, 'media', m.t_media, 'alta', m.t_alta, 'none', m.t_none),
      'transaction', jsonb_build_object('venda', m.tx_venda, 'aluguel', m.tx_aluguel, 'none', m.tx_none)),
    'nicole', jsonb_build_object('leads', m.nicole_leads, 'conversations', (SELECT n FROM convs), 'handed_off', (SELECT handed FROM convs)),
    'duty', jsonb_build_object('entries', (SELECT entries FROM duty), 'reports', (SELECT reports FROM duty_reports), 'reports_with_service', (SELECT with_service FROM duty_reports),
                               'roulette', public.lead_dashboard_roulette(_from, _to, eff)),
    'heatmap', coalesce((SELECT jsonb_agg(jsonb_build_array(dow, h, n) ORDER BY dow, h) FROM heat), '[]'::jsonb),
    'trend', coalesce((SELECT jsonb_agg(jsonb_build_object('bucket', bucket, 'received', received, 'first_contacts', first_contacts) ORDER BY bucket) FROM trend), '[]'::jsonb),
    'by_broker', CASE WHEN director THEN coalesce((SELECT jsonb_agg(jsonb_build_object('broker_id', bt.broker_id, 'name', b.name, 'received', bt.received, 'attended', bt.attended, 'median_response', bt.median_response, 'won', bt.won,
                         'conversion', CASE WHEN bt.received = 0 THEN 0 ELSE floor((200 * bt.won + bt.received)::numeric / (2 * bt.received)) END) ORDER BY bt.received DESC, b.name)
                         FROM brokers_tbl bt LEFT JOIN public.brokers b ON b.id = bt.broker_id), '[]'::jsonb) ELSE NULL END,
    'best_source', (SELECT jsonb_build_object('source', source, 'received', n, 'won', won, 'rate', floor((200 * won + n)::numeric / (2 * n))) FROM best)
  ) INTO result FROM m;
  RETURN result;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.lead_dashboard(date, date, uuid, text, timestamptz)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.lead_dashboard(date, date, uuid, text, timestamptz) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.lead_dashboard(date, date, uuid, text, timestamptz)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.lead_dashboard(date, date, uuid, text, timestamptz) TO authenticated'; END IF; END $g$;
