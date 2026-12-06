-- ELEVE - NOVAS CATEGORIAS DE DESPESAS FINANCEIRAS
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Seguro para executar novamente.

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

SELECT
  'CATEGORIAS FINANCEIRAS ATUALIZADAS' AS status,
  'Anúncios, Publicidade, Impostos, Salários, Cartório, Jurídico e Obras' AS novas_categorias;
