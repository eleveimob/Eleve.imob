-- Privacidade dos leads (decisão do dono, 18/11/2026): o lead é visto SÓ pelo corretor que o adicionou (e pelos parceiros Fifty que ele escolheu).
-- Nem o gestor, nem gerentes, nem ninguém lê, altera ou conta lead de outro corretor. Exceção: lead SEM DONO (ainda não direcionado), que o gestor
-- vê para direcioná-lo; ao ser direcionado ele deixa de ser visto pelo gestor. Os números agregados (resumo de leads) continuam para o gestor.

-- Corretor "do próprio usuário", sem exigir o cargo corretor (o gestor que também é corretor vê os SEUS leads).
CREATE OR REPLACE FUNCTION public.eleve_own_broker_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p.broker_id FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved' AND p.broker_id IS NOT NULL LIMIT 1
$function$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_own_broker_id()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_own_broker_id() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_own_broker_id()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_own_broker_id() TO authenticated'; END IF; END $g$;

-- ---- leads
DROP POLICY IF EXISTS "leads read" ON public.leads;
CREATE POLICY "leads read" ON public.leads FOR SELECT TO authenticated
  USING ((public.eleve_leads_director() AND owner_broker_id IS NULL)
      OR (public.eleve_own_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_own_broker_id() OR public.eleve_own_broker_id() = ANY (fifty_broker_ids))));

DROP POLICY IF EXISTS "leads insert" ON public.leads;
CREATE POLICY "leads insert" ON public.leads FOR INSERT TO authenticated
  WITH CHECK ((public.eleve_leads_director() AND owner_broker_id IS NULL)
           OR (public.eleve_own_broker_id() IS NOT NULL AND owner_broker_id = public.eleve_own_broker_id()));

-- O gestor só consegue mexer em lead sem dono (USING); ao direcionar, o novo dono é aceito (WITH CHECK).
DROP POLICY IF EXISTS "leads update" ON public.leads;
CREATE POLICY "leads update" ON public.leads FOR UPDATE TO authenticated
  USING ((public.eleve_leads_director() AND owner_broker_id IS NULL)
      OR (public.eleve_own_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_own_broker_id() OR public.eleve_own_broker_id() = ANY (fifty_broker_ids))))
  WITH CHECK (public.eleve_leads_director()
      OR (public.eleve_own_broker_id() IS NOT NULL AND (owner_broker_id = public.eleve_own_broker_id() OR public.eleve_own_broker_id() = ANY (fifty_broker_ids))));

DROP POLICY IF EXISTS "leads delete" ON public.leads;
CREATE POLICY "leads delete" ON public.leads FOR DELETE TO authenticated
  USING (public.eleve_leads_director() AND owner_broker_id IS NULL);

-- ---- conversas do WhatsApp: sem lead (atendimento da Nicole) só o gestor; com lead, quem enxerga o lead.
DROP POLICY IF EXISTS "conversas whatsapp: leitura" ON public.whatsapp_conversations;
CREATE POLICY "conversas whatsapp: leitura" ON public.whatsapp_conversations FOR SELECT TO authenticated
  USING ((lead_id IS NULL AND public.is_admin((SELECT auth.uid())))
      OR (lead_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = whatsapp_conversations.lead_id)));
DROP POLICY IF EXISTS "conversas whatsapp: assumir" ON public.whatsapp_conversations;
CREATE POLICY "conversas whatsapp: assumir" ON public.whatsapp_conversations FOR UPDATE TO authenticated
  USING ((lead_id IS NULL AND public.is_admin((SELECT auth.uid())))
      OR (lead_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = whatsapp_conversations.lead_id)))
  WITH CHECK ((lead_id IS NULL AND public.is_admin((SELECT auth.uid())))
      OR (lead_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = whatsapp_conversations.lead_id)));

-- ---- entregas dos portais: o registro traz o nome do lead; o gestor lê só as da integração da imobiliária (sem corretor).
DROP POLICY IF EXISTS "gestor lê entregas dos portais" ON public.lead_webhook_events;
CREATE POLICY "gestor lê entregas dos portais" ON public.lead_webhook_events FOR SELECT TO authenticated
  USING (public.is_admin() AND broker_id IS NULL);

-- ---- resumo de leads: continua dando ao gestor os NÚMEROS de todos os leads, sem expor nenhum lead. Passa a ser SECURITY DEFINER com filtro explícito
-- (a leitura por RLS agora esconderia os leads dos corretores do gestor e o resumo sairia errado). Só devolve contagens e agregados.
DO $$
DECLARE def text; n int;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO def FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = 'public' AND p.proname = 'lead_dashboard';
  IF def IS NULL OR def LIKE '%SECURITY DEFINER%' THEN RETURN; END IF;
  def := replace(def, E'LANGUAGE plpgsql\n STABLE\n SET search_path TO ''''', E'LANGUAGE plpgsql\n STABLE SECURITY DEFINER\n SET search_path TO ''''');
  IF def NOT LIKE '%SECURITY DEFINER%' THEN RAISE EXCEPTION 'lead_dashboard: cabeçalho inesperado'; END IF;
  n := (length(def) - length(replace(def, 'AND (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))', ''))) / length('AND (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))');
  IF n <> 1 THEN RAISE EXCEPTION 'lead_dashboard: filtro de leads (período) não encontrado (%).', n; END IF;
  def := replace(def, 'AND (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))', 'AND (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids)) AND (director OR x.owner_broker_id = me OR me = ANY (x.fifty_broker_ids))');
  n := (length(def) - length(replace(def, E'FROM public.leads x\n    WHERE (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))', ''))) / length(E'FROM public.leads x\n    WHERE (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))');
  IF n <> 1 THEN RAISE EXCEPTION 'lead_dashboard: filtro de leads (visíveis) não encontrado (%).', n; END IF;
  def := replace(def, E'FROM public.leads x\n    WHERE (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids))', E'FROM public.leads x\n    WHERE (eff IS NULL OR x.owner_broker_id = eff OR eff = ANY (x.fifty_broker_ids)) AND (director OR x.owner_broker_id = me OR me = ANY (x.fifty_broker_ids))');
  IF position('AND (eff IS NULL OR c.lead_id IN (SELECT id FROM visible))' IN def) = 0 THEN RAISE EXCEPTION 'lead_dashboard: filtro das conversas não encontrado.'; END IF;
  def := replace(def, 'AND (eff IS NULL OR c.lead_id IN (SELECT id FROM visible))', 'AND ((director AND eff IS NULL) OR c.lead_id IN (SELECT id FROM visible))');
  EXECUTE def;
END $$;
