-- Gerente pode consultar finanças quando a página estiver atribuída,
-- mas somente quem recebeu can_manage=true deve gravar.
-- Política antiga autorizava INSERT/UPDATE/DELETE para todo gerente,
-- contrariando a matriz de aprovações.
DROP POLICY IF EXISTS eleve_staff_financial ON public.financial_expenses;
