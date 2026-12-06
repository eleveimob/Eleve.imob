-- Libera a página de FINANCEIRO para corretores APROVADOS, exclusivamente para os próprios dados.
-- NÃO executa as migrações legadas do repositório. Financeiro corporativo permanece protegido
-- pelas policies is_admin()/eleve_staff_can(), que excluem a função corretor.
-- A visualização do corretor usa my_financial_results() e personal_incomes/personal_expenses com RLS por auth.uid().
DO $eleve$
DECLARE
  definition text;
  existing text := '''property_description'',''documents'',''sales_results'',''goals'']';
  replacement text := '''property_description'',''documents'',''sales_results'',''goals'',''financial'']';
BEGIN
  SELECT pg_get_functiondef(to_regprocedure('public.review_user_access(uuid,text,text)')) INTO definition;
  IF definition IS NULL OR (length(definition) - length(replace(definition, existing, ''))) <> length(existing) THEN
    RAISE EXCEPTION 'Função de aprovação não corresponde à versão auditada: nenhuma alteração aplicada.';
  END IF;
  -- Preserva o restante do workflow: papéis, gestores, decisões, logs e permissões existentes.
  EXECUTE replace(definition, existing, replacement);
END
$eleve$;

-- Usuários corretores já aprovados não precisam de novo cadastro nem de alterar seus dados.
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
SELECT id, 'financial', false
FROM public.profiles
WHERE assigned_role = 'corretor' AND approved IS TRUE AND access_status = 'approved'
ON CONFLICT (user_id, page_key) DO UPDATE SET
  can_manage = false,
  updated_at = now();
