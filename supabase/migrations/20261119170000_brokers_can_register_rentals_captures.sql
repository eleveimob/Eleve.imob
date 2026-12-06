-- Todo corretor aprovado lança as próprias propostas, vendas, locações e captações.
-- Antes: só propostas e vendas tinham política de INSERT para corretor; locações e captações só a equipe/gestor gravava.
-- Regras mantidas: o corretor só grava em NOME PRÓPRIO (broker_id = o dele); a locação nasce 'pending_signature'
-- (como a venda); a captação nasce 'pending' (o gatilho property_captures_approval_guard força isso e a aprovação segue o fluxo oficial);
-- captação do corretor não pode se ligar a link de autorização nem a importação (isso é do fluxo do proprietário/sistema).
DROP POLICY IF EXISTS eleve_broker_rentals_insert ON public.rentals;
CREATE POLICY eleve_broker_rentals_insert ON public.rentals FOR INSERT TO authenticated
  WITH CHECK (public.has_page_access('sales'::text, true) AND broker_id = public.current_broker_id() AND status = 'pending_signature');

DROP POLICY IF EXISTS eleve_broker_captures_insert ON public.property_captures;
CREATE POLICY eleve_broker_captures_insert ON public.property_captures FOR INSERT TO authenticated
  WITH CHECK (public.has_page_access('captures'::text, true) AND broker_id = public.current_broker_id()
              AND authorization_link_id IS NULL AND source_id IS NULL AND approval_status = 'pending');

-- Houston era o único corretor com propostas, vendas e captações só para leitura.
UPDATE public.user_page_permissions SET can_manage = true
 WHERE page_key IN ('proposals', 'sales', 'captures', 'property_description')
   AND can_manage = false
   AND user_id IN (SELECT id FROM public.profiles WHERE assigned_role IN ('corretor', 'broker') AND approved AND access_status = 'approved');
