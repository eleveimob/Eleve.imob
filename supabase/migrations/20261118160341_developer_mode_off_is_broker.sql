-- Modo desenvolvedor de verdade: com o modo DESLIGADO a conta é uma conta de corretor comum (os próprios dados e as páginas padrão de um corretor);
-- com o modo LIGADO tem acesso integral, inclusive às áreas que a limpeza de privacidade de 12/11 tinha tirado (leads, WhatsApp, financeiro pessoal, agenda, memórias),
-- somente leitura nessas áreas. Nada aqui liga ou desliga o modo de ninguém: o estado de cada conta continua o que é.

-- Páginas e permissões de um corretor comum (o conjunto usado hoje por 29 das contas de corretor).
CREATE OR REPLACE FUNCTION public.developer_off_baseline(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN _manage
    THEN _page_key = ANY (ARRAY['captures','property_description','proposals','sales'])
    ELSE _page_key = ANY (ARRAY['attendance','captures','dashboard','documents','financial','goals','opportunities','property_description','property_search','proposals','sales','sales_results'])
  END
$$;

-- Conta de desenvolvedor com o modo desligado? (avaliado a cada consulta, nunca guardado no token de login). Só responde sobre a própria conta de quem chama.
CREATE OR REPLACE FUNCTION public.developer_account_off(_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM public.developer_access d WHERE d.user_id = _user_id AND _user_id = (SELECT auth.uid()) AND d.mode_on IS NOT TRUE), false)
$$;

-- Permissões por página: conta de desenvolvedor desligada só usa o conjunto padrão de corretor, mesmo tendo todas as páginas gravadas.
CREATE OR REPLACE FUNCTION public.has_page_access(_page_key text, _require_manage boolean DEFAULT false, _user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_admin(_user_id)
    OR EXISTS (
      SELECT 1 FROM public.user_page_permissions permission
      WHERE permission.user_id = _user_id
        AND permission.page_key = _page_key
        AND (NOT _require_manage OR permission.can_manage)
        AND (NOT public.developer_account_off(_user_id) OR public.developer_off_baseline(_page_key, _require_manage))
    );
$$;

CREATE OR REPLACE FUNCTION public.my_page_permissions()
RETURNS TABLE(page_key text, can_manage boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT permission.page_key,
         permission.can_manage AND (NOT public.developer_account_off(auth.uid()) OR public.developer_off_baseline(permission.page_key, true))
  FROM public.user_page_permissions permission
  WHERE permission.user_id = auth.uid()
    AND (NOT public.developer_account_off(auth.uid()) OR public.developer_off_baseline(permission.page_key, false))
  ORDER BY permission.page_key;
$$;

-- O cadastro do corretor (captações próprias, coordenação) vale também para a conta de desenvolvedor desligada, mesmo com função de base "gestor".
CREATE OR REPLACE FUNCTION public.eleve_approved_broker_id()
RETURNS uuid LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT p.broker_id FROM public.profiles p WHERE p.id=(SELECT auth.uid())
  AND p.approved IS TRUE AND p.access_status='approved'
  AND (p.assigned_role IN ('corretor','broker') OR public.developer_account_off(p.id))
  AND p.broker_id IS NOT NULL LIMIT 1
$$;

-- Ligar e desligar: desligado remove o papel de gestor de QUALQUER conta de desenvolvedor (inclusive a de base gestora); ligado devolve.
CREATE OR REPLACE FUNCTION public.set_developer_mode(_on boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  dev public.developer_access%ROWTYPE;
BEGIN
  SELECT * INTO dev FROM public.developer_access WHERE user_id = me;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta conta não é de desenvolvedor.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND approved IS TRUE AND access_status = 'approved') THEN RAISE EXCEPTION 'Conta não aprovada.'; END IF;
  UPDATE public.developer_access SET mode_on = _on, updated_at = now() WHERE user_id = me;
  IF _on THEN
    INSERT INTO public.user_roles (user_id, role) SELECT me, 'admin'::public.app_role WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'admin');
  ELSE
    DELETE FROM public.user_roles WHERE user_id = me AND role IN ('admin', 'manager');
    INSERT INTO public.user_roles (user_id, role) SELECT me, 'viewer'::public.app_role WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'viewer');
  END IF;
  IF to_regclass('public.rbac_audit_log') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.rbac_audit_log (actor, action, target_user, detail) VALUES ($1, $2, $1, $3)'
      USING me, CASE WHEN _on THEN 'developer_mode_on' ELSE 'developer_mode_off' END, jsonb_build_object('base_admin', dev.base_admin);
  END IF;
  RETURN jsonb_build_object('enabled', true, 'mode', _on, 'base_admin', dev.base_admin);
END;
$$;

-- Estado atual preservado: contas com o modo desligado que ainda guardavam o papel de gestor passam a ser corretor comum (o modo NÃO é alterado).
DELETE FROM public.user_roles r USING public.developer_access d WHERE r.user_id = d.user_id AND d.mode_on IS NOT TRUE AND r.role IN ('admin', 'manager');
INSERT INTO public.user_roles (user_id, role)
  SELECT d.user_id, 'viewer'::public.app_role FROM public.developer_access d
  WHERE d.mode_on IS NOT TRUE AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = d.user_id AND r.role = 'viewer');

-- Modo ligado: leitura de todas as áreas pessoais (decisão do dono do sistema, reverte em parte a limpeza de 12/11; só leitura, só com o modo ligado).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','lead_activities','lead_documents','lead_document_extractions','lead_rental_proposals','lead_webhook_events','lead_distribution_audit','lead_distribution_queue',
    'whatsapp_conversations','whatsapp_messages','whatsapp_routing_events','personal_expenses','personal_incomes','assistant_memory','appointments','meeting_agendas','meeting_agenda_items']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS developer_mode_read ON public.%I', t);
    EXECUTE format('CREATE POLICY developer_mode_read ON public.%I FOR SELECT TO authenticated USING (public.is_developer_mode())', t);
  END LOOP;
END $$;
