-- =====================================================================
-- ELEVE · SQL parte 3 — exclusão completa de corretores (pode rodar mais de uma vez)
-- Rode depois das partes 1 e 2 (INSTALL_2026_10_19_COMPLETO.sql e INSTALL_2026_10_19_PARTE2.sql).
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Exclusão de corretor pelo gestor, cuidando de todos os vínculos (antes a exclusão
-- direta falhava sempre que o corretor aparecia em Fifty, propostas ou pagamentos).
CREATE OR REPLACE FUNCTION public.admin_delete_broker(_broker_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  broker_name text;
  other_payments integer;
  removed_sales integer;
  removed_payments integer;
  removed_proposals integer;
  removed_captures integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode excluir corretores.';
  END IF;

  SELECT name INTO broker_name FROM public.brokers WHERE id = _broker_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  -- Pagamentos de vendas de OUTROS corretores em que ele recebe (captador, gerente, 2º vendedor/captador):
  -- excluir apagaria o histórico financeiro de outra pessoa, então a exclusão é recusada.
  SELECT count(*) INTO other_payments
  FROM public.financial_payments fp
  JOIN public.sales s ON s.id = fp.sale_id
  WHERE s.broker_id <> _broker_id
    AND _broker_id IN (fp.seller_broker_id, fp.captor_broker_id, fp.manager_broker_id, fp.seller_broker_2_id, fp.captor_broker_2_id);
  IF other_payments > 0 THEN
    RAISE EXCEPTION 'Não é possível excluir %: ele(a) aparece em % pagamento(s) de vendas de outros corretores (como captador, gerente ou Fifty). Excluir apagaria o histórico financeiro dessas vendas. No Financeiro, use "Desfazer" nesses pagamentos e troque o corretor antes de excluir.', broker_name, other_payments;
  END IF;

  -- Onde ele é só o parceiro do Fifty, o registro fica inteiro com o corretor principal.
  UPDATE public.sales SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;
  UPDATE public.property_captures SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;
  UPDATE public.purchase_proposals SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;

  -- O que é dele sai junto (como o aviso de exclusão informa).
  DELETE FROM public.financial_payments fp USING public.sales s WHERE fp.sale_id = s.id AND s.broker_id = _broker_id;
  GET DIAGNOSTICS removed_payments = ROW_COUNT;
  DELETE FROM public.purchase_proposals WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_proposals = ROW_COUNT;
  DELETE FROM public.sales WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_sales = ROW_COUNT;
  DELETE FROM public.property_captures WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_captures = ROW_COUNT;

  -- A conta de login vinculada continua existindo, mas sem corretor (não vê dados).
  UPDATE public.profiles SET broker_id = NULL WHERE broker_id = _broker_id;

  DELETE FROM public.brokers WHERE id = _broker_id;

  RETURN jsonb_build_object(
    'name', broker_name,
    'sales', removed_sales,
    'payments', removed_payments,
    'proposals', removed_proposals,
    'captures', removed_captures
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_broker(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_broker(uuid) TO authenticated, service_role;
