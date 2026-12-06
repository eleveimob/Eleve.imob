-- Acessos padrão do corretor ao aprovar um cadastro (pedido do dono, 18/11/2026).
-- Ver: dashboard, vendas, propostas, captações, oportunidades, busca em portais, descrição de imóvel, documentos, links úteis, marca d'água,
--      metas, resultados de vendas, financeiro, equipe e backups. Alterar: só links úteis e marca d'água.
-- Sem acesso: roleta, contratos e institucional. Só vale para cadastros aprovados daqui para frente; contas existentes não mudam.
CREATE OR REPLACE FUNCTION public.review_user_access(_target_user_id uuid, _assigned_role text, _decision text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 p public.profiles%ROWTYPE;
 linked_broker uuid;
 mapped_role public.app_role;
 page text;
 manageable boolean;
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente gestor autorizado pode aprovar cadastros.'; END IF;
 IF _target_user_id=(SELECT auth.uid()) THEN RAISE EXCEPTION 'Não altere seu próprio acesso.'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=_target_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
 IF _decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'Decisão inválida.'; END IF;
 IF lower(coalesce(p.email,''))='arthur.barcellos@live.com' THEN RAISE EXCEPTION 'Conta principal protegida.'; END IF;
 IF _decision='approve' AND _assigned_role NOT IN ('corretor','gerente','administrativo','juridico','gestor')
    THEN RAISE EXCEPTION 'Cargo inválido.'; END IF;
 DELETE FROM public.user_page_permissions WHERE user_id=_target_user_id;
 DELETE FROM public.user_roles WHERE user_id=_target_user_id;
 IF _decision='reject' THEN
   INSERT INTO public.user_roles(user_id,role) VALUES(_target_user_id,'viewer');
   UPDATE public.profiles SET approved=false,access_status='rejected',assigned_role=null,broker_id=null,
    reviewed_at=now(),reviewed_by=(SELECT auth.uid()) WHERE id=_target_user_id;
   RETURN;
 END IF;
 linked_broker:=NULL;
 IF _assigned_role='corretor' THEN
   SELECT id INTO linked_broker FROM public.brokers
   WHERE lower(trim(coalesce(email,'')))=lower(trim(coalesce(p.email,'')))
   AND nullif(trim(coalesce(p.email,'')),'') IS NOT NULL
   ORDER BY active DESC,created_at LIMIT 1;
   IF linked_broker IS NULL THEN
     INSERT INTO public.brokers(name,email,active)
       VALUES(coalesce(nullif(trim(p.full_name),''),split_part(p.email,'@',1)),p.email,true)
       RETURNING id INTO linked_broker;
   END IF;
 END IF;
 mapped_role:=CASE WHEN _assigned_role='gestor' THEN 'admin'::public.app_role
                   WHEN _assigned_role='gerente' THEN 'manager'::public.app_role
                   ELSE 'viewer'::public.app_role END;
 INSERT INTO public.user_roles(user_id,role) VALUES(_target_user_id,mapped_role);
 UPDATE public.profiles
 SET approved=true,access_status='approved',assigned_role=_assigned_role,
 broker_id=linked_broker,approved_at=now(),approved_by=(SELECT auth.uid()),
 reviewed_at=now(),reviewed_by=(SELECT auth.uid())
 WHERE id=_target_user_id;
 -- Somente permissões explicitamente vinculadas ao cargo; nunca herdar admin por engano.
 IF _assigned_role <> 'gestor' THEN
   FOR page IN
    SELECT unnest(CASE _assigned_role
      WHEN 'corretor' THEN ARRAY['dashboard','sales','proposals','captures','opportunities','property_search','property_description','documents','useful_links','watermark','goals','sales_results','financial','brokers','backups']
      WHEN 'gerente' THEN ARRAY['dashboard','attendance','sales','proposals','captures','opportunities','property_search','property_description','contracts','documents','institutional','useful_links','watermark','goals','sales_results','financial','brokers']
      WHEN 'administrativo' THEN ARRAY['dashboard','sales','proposals','captures','contracts','documents','institutional','useful_links','financial','brokers']
      WHEN 'juridico' THEN ARRAY['dashboard','proposals','captures','contracts','documents','institutional']
      ELSE ARRAY[]::text[] END)
   LOOP
     manageable:=CASE WHEN _assigned_role='corretor' THEN page IN ('useful_links','watermark')
       WHEN _assigned_role='gerente' THEN page NOT IN ('financial')
       WHEN _assigned_role='administrativo' THEN page IN ('sales','proposals','documents','contracts','financial')
       WHEN _assigned_role='juridico' THEN page IN ('contracts','documents')
       ELSE false END;
     INSERT INTO public.user_page_permissions(user_id,page_key,can_manage)
     VALUES(_target_user_id,page,manageable)
     ON CONFLICT(user_id,page_key) DO UPDATE SET can_manage=excluded.can_manage,updated_at=now();
   END LOOP;
 END IF;
END $function$;
