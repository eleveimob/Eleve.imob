-- Gerente também é corretor da imobiliária: vende, propõe, capta, loca, tem leads e financeiro próprios, ALÉM das atribuições de gerência.
-- A causa raiz era a função que diz "qual corretor sou eu" (eleve_approved_broker_id) devolver vazio para o cargo gerente: propostas, leitura das
-- próprias captações/metas/links e vários recursos por página não funcionavam para ele (o INSERT de proposta era recusado).
CREATE OR REPLACE FUNCTION public.eleve_approved_broker_id()
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p.broker_id FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.approved IS TRUE AND p.access_status = 'approved'
    AND (p.assigned_role IN ('corretor', 'broker', 'gerente') OR public.developer_account_off(p.id)) AND p.broker_id IS NOT NULL LIMIT 1
$$;

-- Gerente pode receber meta individual como vendedor.
CREATE OR REPLACE FUNCTION public.is_eligible_monthly_goal_broker(_broker_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT coalesce(exists (
    SELECT 1 FROM public.profiles p JOIN public.brokers b ON b.id = p.broker_id
    WHERE p.broker_id = _broker_id AND p.approved IS TRUE AND p.access_status = 'approved' AND p.assigned_role IN ('corretor', 'gerente')
      AND b.active IS TRUE AND b.archived_at IS NULL), false);
$function$;

-- Páginas de corretor que o gerente passa a ter (dados sempre só os dele): Financeiro, WhatsApp, Mercado atual e Histórico.
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
SELECT pr.id, k.key, k.manage
FROM public.profiles pr
CROSS JOIN (VALUES ('financial', true), ('whatsapp', false), ('market', false), ('history', false)) AS k(key, manage)
WHERE pr.approved IS TRUE AND pr.access_status = 'approved' AND pr.assigned_role = 'gerente'
ON CONFLICT (user_id, page_key) DO NOTHING;

-- Gerentes aprovados daqui para frente já nascem com as páginas de corretor (aprovação do cadastro e troca de cargo).
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.review_user_access(uuid,text,text)'));
  IF position('''esign'',''whatsapp'',''market'',''history'',''dashboard'',''attendance''' IN def) = 0 AND position('WHEN ''gerente'' THEN ARRAY[''dashboard'',' IN def) > 0 THEN
    def := replace(def, 'WHEN ''gerente'' THEN ARRAY[''dashboard'',', 'WHEN ''gerente'' THEN ARRAY[''leads'',''rentals'',''certificates'',''active_capture'',''esign'',''whatsapp'',''market'',''history'',''dashboard'',');
    EXECUTE def;
  END IF;
  def := pg_get_functiondef(to_regprocedure('public.set_user_access_role(uuid,text)'));
  IF position('''active_capture''' IN def) = 0 AND position('''leads'');' IN def) > 0 THEN
    def := replace(def, '''leads'');', '''leads''); IF _role = ''gerente'' THEN INSERT INTO public.user_page_permissions (user_id, page_key, can_manage) SELECT _target_user_id, k.key, k.key = ''financial'' FROM (VALUES (''leads''), (''rentals''), (''certificates''), (''active_capture''), (''esign''), (''whatsapp''), (''market''), (''history''), (''financial'')) AS k(key) ON CONFLICT (user_id, page_key) DO NOTHING; END IF;');
    EXECUTE def;
  END IF;
END
$do$;
