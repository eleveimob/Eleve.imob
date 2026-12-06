-- O gatilho property_captures_approval_guard define o status final (pendente, ou aprovado direto quando não há gerente/subgerente para aprovar); a política precisa aceitar os dois.
DROP POLICY IF EXISTS eleve_broker_captures_insert ON public.property_captures;
CREATE POLICY eleve_broker_captures_insert ON public.property_captures FOR INSERT TO authenticated
  WITH CHECK (has_page_access('captures'::text, true) AND (broker_id = current_broker_id()) AND (authorization_link_id IS NULL) AND (source_id IS NULL) AND (approval_status IN ('pending', 'approved')));
