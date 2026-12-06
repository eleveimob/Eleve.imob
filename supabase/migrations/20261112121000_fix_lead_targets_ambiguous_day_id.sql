-- Correção: public.lead_targets() falhava SEMPRE com "column reference day_id is ambiguous" (a variável tinha o mesmo nome da coluna
-- attendance_entries.day_id), então a lista de corretores para direcionar leads nunca carregava. Variável renomeada; sem mudar o retorno.
-- A mensagem de recusa agora diz "somente o Gestor" (a Secretária deixou de direcionar leads em 12/11/2026).
CREATE OR REPLACE FUNCTION public.lead_targets()
RETURNS TABLE(broker_id uuid, name text, photo_url text, in_roleta boolean, roleta_status text, draw_order integer, open_leads integer, leads_today integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_day uuid;
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor direciona leads.' USING ERRCODE = '42501'; END IF;
  SELECT d.id INTO v_day FROM public.attendance_days d WHERE d.attendance_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date LIMIT 1;
  RETURN QUERY
  SELECT b.id, b.name, b.photo_url,
         coalesce(e.status = 'present', false),
         e.status::text,
         e.draw_order::integer,
         (SELECT count(*)::integer FROM public.leads l WHERE l.owner_broker_id = b.id AND l.archived_at IS NULL AND l.stage NOT IN ('won', 'lost')),
         (SELECT count(*)::integer FROM public.leads l WHERE l.owner_broker_id = b.id AND l.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'))
  FROM public.brokers b
  LEFT JOIN public.attendance_entries e ON e.broker_id = b.id AND e.day_id = v_day
  WHERE b.active IS TRUE AND b.archived_at IS NULL
  ORDER BY coalesce(e.status = 'present', false) DESC, e.draw_order NULLS LAST, b.name;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.lead_targets()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.lead_targets() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.lead_targets()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.lead_targets() TO authenticated'; END IF; END $g$;
