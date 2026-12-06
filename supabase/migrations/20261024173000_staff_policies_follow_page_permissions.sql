-- Cargos administrativos passam a obedecer às permissões de página definidas pelo gestor.
--
-- Estas quatro políticas liberavam leitura/escrita para gerente, administrativo e jurídico
-- apenas pelo cargo, ignorando user_page_permissions. Assim, o gestor revogava a página
-- "Vendas" de um gerente na tela de acessos, mas o banco continuava entregando as vendas.
-- As políticas eleve_staff_*_read/_write (eleve_staff_can) já cobrem os mesmos
-- cargos respeitando a permissão da página, então as amplas são redundantes.
DROP POLICY IF EXISTS "eleve_staff_sales" ON public.sales;
DROP POLICY IF EXISTS "eleve_staff_proposals" ON public.purchase_proposals;
DROP POLICY IF EXISTS "eleve_staff_capture_read" ON public.property_captures;
DROP POLICY IF EXISTS "eleve_staff_contracts_read" ON public.document_files;
