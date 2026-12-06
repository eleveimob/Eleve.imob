-- ELEVE: amplia as categorias de custos mensais do Financeiro.
-- Novas categorias: Anúncios, Publicidade, Impostos, Salários, Cartório, Jurídico e Obras.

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
      'ads',
      'advertising',
      'taxes',
      'salaries',
      'notary',
      'legal',
      'construction',
      'varied'
    )
  );

SELECT 'NOVAS CATEGORIAS FINANCEIRAS INSTALADAS COM SUCESSO' AS resultado;
