-- Destinatários das notificações push da aprovação de captações. Só o serviço (função de notificações agendadas) executa.
--  * captação PENDENTE (últimas 72 h): os gestores e o gerente da equipe do corretor;
--  * captação DECIDIDA por uma pessoa (últimas 72 h; as aprovadas automaticamente na migração não entram): o corretor.
-- Aditivo e idempotente.

CREATE OR REPLACE FUNCTION public.capture_approval_push_targets()
RETURNS TABLE (event text, capture_id uuid, user_id uuid, property_code text, broker_name text, status text, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT 'pending'::text, c.id, t.uid, c.property_code, b.name, c.approval_status, NULL::text
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  CROSS JOIN LATERAL (
    SELECT ur.user_id AS uid FROM public.user_roles ur WHERE ur.role = 'admin'
    UNION
    SELECT pr.id FROM public.management_team_members m
      JOIN public.management_teams mt ON mt.id = m.team_id AND mt.active
      JOIN public.profiles pr ON pr.broker_id = mt.manager_broker_id AND pr.approved
     WHERE m.broker_id = c.broker_id
  ) t
  WHERE c.approval_status = 'pending' AND c.created_at > now() - interval '72 hours'
  UNION ALL
  SELECT 'decided'::text, c.id, pr.id, c.property_code, b.name, c.approval_status, c.rejection_reason
  FROM public.property_captures c
  JOIN public.brokers b ON b.id = c.broker_id
  JOIN public.profiles pr ON pr.broker_id = c.broker_id AND pr.approved
  WHERE c.approval_status IN ('approved', 'rejected') AND c.decided_by IS NOT NULL AND c.decided_by <> pr.id
    AND c.decided_at > now() - interval '72 hours';
$function$;

DO $g$ BEGIN IF to_regprocedure('public.capture_approval_push_targets()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.capture_approval_push_targets() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.capture_approval_push_targets()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.capture_approval_push_targets() TO service_role'; END IF; END $g$;
