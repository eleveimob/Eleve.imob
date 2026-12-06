-- Todos os corretores aprovados passam a ter: Mercado atual, Controle de leads, Marca d'água, Links úteis e Financeiro.
-- Cada um enxerga só o que é seu: leads (dono), financeiro pessoal e repasses próprios (created_by / RPC própria); nada da imobiliária nem de outro corretor.
-- Quem já tinha a permissão com nível de edição maior mantém (ON CONFLICT DO NOTHING).
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
SELECT pr.id, k.key, k.manage
FROM public.profiles pr
CROSS JOIN (VALUES ('market', false), ('leads', false), ('watermark', true), ('useful_links', true), ('financial', true)) AS k(key, manage)
WHERE pr.approved IS TRUE AND pr.access_status = 'approved' AND pr.assigned_role = 'corretor'
ON CONFLICT (user_id, page_key) DO NOTHING;

-- Quem tinha a página só para ver (financeiro, marca d'água, links úteis) passa a poder lançar e editar o que é próprio.
UPDATE public.user_page_permissions up SET can_manage = true, updated_at = now()
FROM public.profiles pr
WHERE pr.id = up.user_id AND pr.approved IS TRUE AND pr.access_status = 'approved' AND pr.assigned_role = 'corretor'
  AND up.page_key IN ('watermark', 'useful_links', 'financial') AND up.can_manage IS NOT TRUE;

-- O modo desenvolvedor também não lê o financeiro pessoal de ninguém (lançamentos de receita, despesa e cartões são privados de cada conta).
DO $do$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_policy po JOIN pg_class c ON c.oid = po.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND po.polname = 'developer_mode_read' AND c.relname LIKE 'personal\_%' ESCAPE '\' LOOP
    EXECUTE format('DROP POLICY IF EXISTS developer_mode_read ON public.%I', t);
  END LOOP;
END
$do$;
