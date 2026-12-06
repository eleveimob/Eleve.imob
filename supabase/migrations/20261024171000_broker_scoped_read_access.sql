-- Leituras que o corretor realmente usa no aplicativo e que o banco bloqueava.
--
-- As políticas de 24/10 liberaram a leitura dessas tabelas apenas para gestor e cargos
-- administrativos. Corretores com a página liberada viam erro ou tela vazia em Links úteis,
-- Institucional, Documentos e Busca em portais, e não enxergavam em Captações os links de
-- autorização que eles mesmos geraram.
--
-- Regra aplicada: o corretor só lê (nunca escreve) o conteúdo de consulta da equipe,
-- e dados pessoais seguem restritos ao dono (busca própria, links próprios).
-- Gestor e cargos administrativos continuam como antes.

-- Consulta liberada a corretor aprovado com a página liberada pelo gestor.
DROP POLICY IF EXISTS "eleve_broker_useful_links_read" ON public.useful_links;
CREATE POLICY "eleve_broker_useful_links_read" ON public.useful_links FOR SELECT TO authenticated
USING (public.has_page_access('useful_links', false) AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

DROP POLICY IF EXISTS "eleve_broker_company_rules_read" ON public.company_rules;
CREATE POLICY "eleve_broker_company_rules_read" ON public.company_rules FOR SELECT TO authenticated
USING (public.has_page_access('institutional', false) AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

DROP POLICY IF EXISTS "eleve_broker_meeting_agendas_read" ON public.meeting_agendas;
CREATE POLICY "eleve_broker_meeting_agendas_read" ON public.meeting_agendas FOR SELECT TO authenticated
USING (public.has_page_access('institutional', false) AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

DROP POLICY IF EXISTS "eleve_broker_meeting_agenda_items_read" ON public.meeting_agenda_items;
CREATE POLICY "eleve_broker_meeting_agenda_items_read" ON public.meeting_agenda_items FOR SELECT TO authenticated
USING (public.has_page_access('institutional', false) AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

DROP POLICY IF EXISTS "eleve_broker_document_files_read" ON public.document_files;
CREATE POLICY "eleve_broker_document_files_read" ON public.document_files FOR SELECT TO authenticated
USING (public.has_page_access('documents', false) AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL);

DROP POLICY IF EXISTS "eleve_broker_documents_storage_read" ON storage.objects;
CREATE POLICY "eleve_broker_documents_storage_read" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'eleve-documents'
  AND public.has_page_access('documents', false)
  AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL
);

-- Busca em portais: cada usuário lê somente as buscas que ele mesmo iniciou.
CREATE OR REPLACE FUNCTION public.eleve_owns_property_search(_search_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.assisted_property_searches s
    WHERE s.id = _search_id AND s.created_by = (SELECT auth.uid())
  );
$function$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_owns_property_search(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_owns_property_search(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_owns_property_search(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_owns_property_search(uuid) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "eleve_own_property_searches_read" ON public.assisted_property_searches;
CREATE POLICY "eleve_own_property_searches_read" ON public.assisted_property_searches FOR SELECT TO authenticated
USING (created_by = (SELECT auth.uid()) AND public.has_page_access('property_search', false));

DROP POLICY IF EXISTS "eleve_own_property_search_results_read" ON public.assisted_property_search_results;
CREATE POLICY "eleve_own_property_search_results_read" ON public.assisted_property_search_results FOR SELECT TO authenticated
USING (public.has_page_access('property_search', false) AND public.eleve_owns_property_search(search_id));

DROP POLICY IF EXISTS "eleve_own_property_search_runs_read" ON public.assisted_property_search_source_runs;
CREATE POLICY "eleve_own_property_search_runs_read" ON public.assisted_property_search_source_runs FOR SELECT TO authenticated
USING (public.has_page_access('property_search', false) AND public.eleve_owns_property_search(search_id));

-- Captações: o corretor vê apenas os links de autorização em que ele é o responsável,
-- co-captador ou quem gerou, e o envio do proprietário vinculado a esses links.
CREATE OR REPLACE FUNCTION public.eleve_owns_capture_link(_link_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.capture_authorization_links l
    WHERE l.id = _link_id
      AND (
        l.created_by = (SELECT auth.uid())
        OR l.seller_broker_id = (SELECT public.eleve_approved_broker_id())
        OR (SELECT public.eleve_approved_broker_id()) = ANY (COALESCE(l.co_broker_ids, '{}'::uuid[]))
      )
  );
$function$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_owns_capture_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_owns_capture_link(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_owns_capture_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_owns_capture_link(uuid) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS "eleve_broker_own_capture_links_read" ON public.capture_authorization_links;
CREATE POLICY "eleve_broker_own_capture_links_read" ON public.capture_authorization_links FOR SELECT TO authenticated
USING (
  public.has_page_access('captures', false)
  AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL
  AND public.eleve_owns_capture_link(id)
);

DROP POLICY IF EXISTS "eleve_broker_own_capture_submissions_read" ON public.capture_authorization_submissions;
CREATE POLICY "eleve_broker_own_capture_submissions_read" ON public.capture_authorization_submissions FOR SELECT TO authenticated
USING (
  public.has_page_access('captures', false)
  AND (SELECT public.eleve_approved_broker_id()) IS NOT NULL
  AND public.eleve_owns_capture_link(link_id)
);
