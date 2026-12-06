-- Acessos por página: o painel do gestor passa a listar TODAS as páginas do sistema (antes faltavam Controle de leads, Locações, Certidões,
-- Captação ativa, Assinatura eletrônica, Atendimento WhatsApp, Mercado atual e Histórico, que seguiam a permissão de outra página ou ficavam sempre abertas).
-- Novas chaves: leads, rentals, certificates, active_capture, esign, whatsapp, market, history.
-- Quem já tinha a página "mãe" ganha a nova (para ninguém perder acesso); o gestor pode desligar página por página depois.

ALTER TABLE public.user_page_permissions DROP CONSTRAINT IF EXISTS user_page_permissions_page_key_check;
ALTER TABLE public.user_page_permissions ADD CONSTRAINT user_page_permissions_page_key_check CHECK (page_key = ANY (ARRAY[
  'dashboard', 'attendance', 'sales', 'proposals', 'captures', 'opportunities', 'property_search', 'property_description', 'contracts', 'documents',
  'institutional', 'useful_links', 'watermark', 'goals', 'sales_results', 'financial', 'brokers', 'backups',
  'leads', 'rentals', 'certificates', 'active_capture', 'esign', 'whatsapp', 'market', 'history'
]));

-- Páginas novas contam como leitura básica quando a conta de desenvolvedor está com o modo desligado (igual às demais páginas de corretor).
CREATE OR REPLACE FUNCTION public.developer_off_baseline(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $function$
  SELECT CASE WHEN _manage THEN _page_key = ANY (ARRAY['captures','property_description','proposals','sales'])
    ELSE _page_key = ANY (ARRAY['attendance','captures','dashboard','documents','financial','goals','opportunities','property_description','property_search','proposals','sales','sales_results',
                                'leads','rentals','certificates','active_capture','esign','whatsapp','market','history']) END
$function$;

-- O gestor grava as permissões pelo painel: a lista de chaves aceitas passa a incluir as novas.
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.replace_user_page_permissions(uuid,jsonb)'));
  IF position('''esign''' IN def) = 0 THEN
    def := replace(def, '''backups''', '''backups'', ''leads'', ''rentals'', ''certificates'', ''active_capture'', ''esign'', ''whatsapp'', ''market'', ''history''');
    IF position('''esign''' IN def) = 0 THEN RAISE EXCEPTION 'replace_user_page_permissions: lista não encontrada'; END IF;
    EXECUTE def;
  END IF;
END
$do$;

-- Novos corretores aprovados já nascem com as páginas novas (acesso de leitura; só o gestor muda depois).
DO $do$
DECLARE fn text; def text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.review_user_access(uuid,text,text)', 'public.set_user_access_role(uuid,text)'] LOOP
    BEGIN
      def := pg_get_functiondef(fn::regprocedure);
    EXCEPTION WHEN undefined_function THEN CONTINUE;
    END;
    IF position('''esign''' IN def) = 0 AND position('WHEN ''corretor'' THEN ARRAY[''dashboard'',' IN def) > 0 THEN
      def := replace(def, 'WHEN ''corretor'' THEN ARRAY[''dashboard'',', 'WHEN ''corretor'' THEN ARRAY[''leads'',''rentals'',''certificates'',''active_capture'',''esign'',''whatsapp'',''market'',''history'',''dashboard'',');
      EXECUTE def;
    END IF;
  END LOOP;
END
$do$;

-- Quem já tem a página mãe ganha a nova (mesmo nível de edição da mãe).
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
SELECT p.user_id, m.new_key, p.can_manage
FROM public.user_page_permissions p
JOIN (VALUES ('sales', 'leads'), ('sales', 'rentals'), ('sales', 'certificates'), ('captures', 'active_capture'), ('documents', 'esign')) AS m(parent_key, new_key) ON m.parent_key = p.page_key
ON CONFLICT (user_id, page_key) DO NOTHING;

-- Atendimento WhatsApp, Mercado atual e Histórico eram abertos a todo corretor aprovado: continuam abertos até o gestor desligar.
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
SELECT pr.id, k.key, false
FROM public.profiles pr
CROSS JOIN (VALUES ('whatsapp'), ('market'), ('history')) AS k(key)
WHERE pr.approved IS TRUE AND pr.access_status = 'approved' AND pr.assigned_role = 'corretor'
ON CONFLICT (user_id, page_key) DO NOTHING;
