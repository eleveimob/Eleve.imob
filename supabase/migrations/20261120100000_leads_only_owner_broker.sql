-- Leads são privados do corretor dono (e do parceiro Fifty): nem o gestor, nem a conta em modo desenvolvedor leem os leads de corretores.
-- O gestor continua vendo e direcionando só os leads SEM dono (a fila da roleta/Nicole).

-- 1) Modo desenvolvedor não lê mais conteúdo de lead (lead, atividades, documentos, extrações, propostas de locação, conversas e mensagens de WhatsApp).
DROP POLICY IF EXISTS developer_mode_read ON public.leads;
DROP POLICY IF EXISTS developer_mode_read ON public.lead_activities;
DROP POLICY IF EXISTS developer_mode_read ON public.lead_documents;
DROP POLICY IF EXISTS developer_mode_read ON public.lead_document_extractions;
DROP POLICY IF EXISTS developer_mode_read ON public.lead_rental_proposals;
DROP POLICY IF EXISTS developer_mode_read ON public.whatsapp_conversations;
DROP POLICY IF EXISTS developer_mode_read ON public.whatsapp_messages;

-- 2) Dados de contato, conversa e histórico trazidos do sistema anterior: só o corretor dono (premiações e divisão de comissão seguem com o gestor).
DROP POLICY IF EXISTS legacy_records_admin_read ON public.legacy_import_records;
CREATE POLICY legacy_records_admin_read ON public.legacy_import_records FOR SELECT TO authenticated
  USING ((public.is_admin() OR public.is_developer_mode()) AND entity NOT IN ('lead_history', 'lead_contact', 'lead_extra'));

-- 3) Direcionar leads vale só para leads sem dono: o gestor não move nem remove o responsável de um lead que já é de um corretor.
CREATE OR REPLACE FUNCTION public.assign_leads(_lead_ids uuid[], _broker_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  target_name text;
  changed integer;
BEGIN
  IF NOT public.eleve_leads_director() THEN RAISE EXCEPTION 'Somente o Gestor ou a Secretária direcionam leads.'; END IF;
  IF _lead_ids IS NULL OR coalesce(array_length(_lead_ids, 1), 0) = 0 THEN RETURN 0; END IF;
  IF array_length(_lead_ids, 1) > 500 THEN RAISE EXCEPTION 'Direcione no máximo 500 leads por vez.'; END IF;
  IF _broker_id IS NULL THEN RAISE EXCEPTION 'Escolha o corretor que vai receber o lead.'; END IF;
  SELECT b.name INTO target_name FROM public.brokers b WHERE b.id = _broker_id AND b.active IS TRUE AND b.archived_at IS NULL;
  IF target_name IS NULL THEN RAISE EXCEPTION 'Corretor não encontrado ou inativo.'; END IF;
  PERFORM set_config('eleve.lead_assign', 'on', true);
  WITH moved AS (
    UPDATE public.leads SET owner_broker_id = _broker_id, last_activity_at = now()
    WHERE id = ANY (_lead_ids) AND owner_broker_id IS NULL
    RETURNING id
  ), resolved AS (
    UPDATE public.lead_distribution_queue q SET status = 'distribuido', resolved_at = now()
    WHERE q.lead_id IN (SELECT id FROM moved) AND q.status = 'pendente'
    RETURNING 1
  ), logged AS (
    INSERT INTO public.lead_activities (lead_id, kind, body, actor)
    SELECT m.id, 'assigned', 'Direcionado a ' || target_name || '.', (SELECT auth.uid()) FROM moved m
    RETURNING 1
  )
  SELECT count(*)::integer INTO changed FROM moved;
  RETURN changed;
END;
$function$;

-- 4) A distribuição da Nicole também só mexe em lead sem dono (a redistribuição de lead de corretor deixa de existir para o gestor).
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.distribute_nicole_lead(uuid,uuid,text,boolean)'));
  IF position('O lead já pertence a um corretor' IN def) = 0 THEN
    def := replace(def, 'IF old_owner IS NOT DISTINCT FROM _broker_id THEN',
      'IF old_owner IS NOT NULL THEN RAISE EXCEPTION ''O lead já pertence a um corretor e não pode ser movido pelo gestor.'' USING ERRCODE = ''42501''; END IF; IF old_owner IS NOT DISTINCT FROM _broker_id THEN');
    IF position('O lead já pertence a um corretor' IN def) = 0 THEN RAISE EXCEPTION 'distribute_nicole_lead: trecho não encontrado'; END IF;
    EXECUTE def;
  END IF;
END
$do$;
