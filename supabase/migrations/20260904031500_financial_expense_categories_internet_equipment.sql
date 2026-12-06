-- ELEVE: amplia as categorias de custos mensais do Financeiro.
-- Novas categorias: Internet e Equipamentos / mobília.

ALTER TABLE public.financial_expenses
  DROP CONSTRAINT IF EXISTS financial_expenses_category_check;

ALTER TABLE public.financial_expenses
  ADD CONSTRAINT financial_expenses_category_check
  CHECK (
    category IN (
      'rent',
      'coffee',
      'energy',
      'water',
      'internet',
      'stationery',
      'cleaning',
      'equipment_furniture',
      'varied'
    )
  );

SELECT 'CATEGORIAS INTERNET E EQUIPAMENTOS/MOBILIA INSTALADAS COM SUCESSO' AS resultado;
