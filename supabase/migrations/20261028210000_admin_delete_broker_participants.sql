-- A exclusão de corretor passa a considerar os participantes de vendas (2º vendedor, captadores
-- e gerentes em listas). Antes, quem só aparecia nessas listas caía no erro técnico de
-- financial_participant_allocations_broker_id_fkey.
CREATE OR REPLACE FUNCTION public.admin_delete_broker(_broker_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  broker_name text;
  blocked_codes text;
  blocked_count integer;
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

  -- Vendas de OUTROS corretores já autorizadas no Financeiro em que ele recebe: excluir apagaria
  -- o histórico financeiro de outra pessoa, e os participantes dessas vendas são protegidos.
  SELECT count(*), string_agg(DISTINCT s.property_code, ', ')
    INTO blocked_count, blocked_codes
  FROM public.sales s
  WHERE s.broker_id <> _broker_id
    AND EXISTS (SELECT 1 FROM public.financial_payments fp WHERE fp.sale_id = s.id)
    AND (
      _broker_id = ANY(s.seller_partner_ids)
      OR _broker_id = ANY(s.captor_broker_ids)
      OR _broker_id = ANY(s.manager_broker_ids)
      OR EXISTS (
        SELECT 1 FROM public.financial_payments fp
        WHERE fp.sale_id = s.id
          AND _broker_id IN (fp.seller_broker_id, fp.captor_broker_id, fp.manager_broker_id, fp.seller_broker_2_id, fp.captor_broker_2_id)
      )
      OR EXISTS (SELECT 1 FROM public.financial_participant_allocations a WHERE a.sale_id = s.id AND a.broker_id = _broker_id)
    );
  IF blocked_count > 0 THEN
    RAISE EXCEPTION 'Não é possível excluir %: ele(a) recebe comissão em % venda(s) de outros corretores já autorizada(s) no Financeiro (imóvel: %). Excluir apagaria o histórico financeiro dessas vendas. No Financeiro, desfaça a autorização dessa(s) venda(s), troque o corretor na venda e depois exclua.', broker_name, blocked_count, blocked_codes;
  END IF;

  -- Vendas de outros ainda sem autorização financeira: ele só sai da lista de participantes.
  UPDATE public.sales
     SET seller_partner_ids = array_remove(seller_partner_ids, _broker_id),
         captor_broker_ids = array_remove(captor_broker_ids, _broker_id),
         manager_broker_ids = array_remove(manager_broker_ids, _broker_id)
   WHERE broker_id <> _broker_id
     AND (_broker_id = ANY(seller_partner_ids) OR _broker_id = ANY(captor_broker_ids) OR _broker_id = ANY(manager_broker_ids));
  UPDATE public.property_captures
     SET co_broker_ids = array_remove(co_broker_ids, _broker_id)
   WHERE _broker_id = ANY(co_broker_ids);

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

DO $g$ BEGIN IF to_regprocedure('public.admin_delete_broker(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.admin_delete_broker(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.admin_delete_broker(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.admin_delete_broker(uuid) TO authenticated, service_role'; END IF; END $g$;
