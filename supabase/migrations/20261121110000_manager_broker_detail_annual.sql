-- Detalhe do corretor para o gerente/gestor: aceita o ANO inteiro (mês nulo = ano comercial, do dia 6 de janeiro ao dia 5 de janeiro seguinte)
-- e traz mais dados de cada venda (parceiro Fifty, captadores, gerentes, coordenação, datas e observação). Nunca devolve comissão.
CREATE OR REPLACE FUNCTION public.manager_broker_detail(_broker_id uuid, _year integer, _month integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  d0 date;
  d1 date;
  result jsonb;
BEGIN
  IF NOT public.eleve_manages_broker(_broker_id) THEN RAISE EXCEPTION 'Você não gerencia este corretor.' USING ERRCODE = '42501'; END IF;
  IF _year NOT BETWEEN 2000 AND 2200 OR (_month IS NOT NULL AND _month NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'Período inválido.'; END IF;
  IF _month IS NULL THEN
    d0 := make_date(_year, 1, 1);
    d1 := make_date(_year + 1, 1, 1);
  ELSE
    d0 := make_date(_year, _month, 1);
    d1 := (make_date(_year, _month, 1) + interval '1 month')::date;
  END IF;
  SELECT jsonb_build_object(
    'broker', (SELECT jsonb_build_object('id', b.id, 'name', b.name, 'photo_url', b.photo_url) FROM public.brokers b WHERE b.id = _broker_id),
    'sales', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', x.id, 'property_code', x.property_code, 'sale_date', x.sale_date, 'proposal_date', x.proposal_date, 'sale_value', x.sale_value, 'status', x.status,
        'is_fifty', x.is_fifty, 'buyer_name', x.buyer_name, 'broker_id', x.broker_id, 'fifty_broker_id', x.fifty_broker_id,
        'captor_broker_ids', x.captor_broker_ids, 'manager_broker_ids', x.manager_broker_ids, 'coordinator_broker_id', x.coordinator_broker_id,
        'notes', x.notes, 'created_at', x.created_at) ORDER BY x.sale_date DESC)
      FROM public.sales x
      WHERE x.sale_date >= (d0 + interval '5 days') AND x.sale_date < (d1 + interval '5 days') AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'property_address', x.property_address, 'proposal_date', x.proposal_date,
        'offered_value', x.offered_value, 'asking_value', x.asking_value, 'down_payment', x.down_payment, 'payment_terms', x.payment_terms, 'valid_until', x.valid_until,
        'seller_name', x.seller_name, 'notes', x.notes, 'attachment_path', x.attachment_path, 'attachment_name', x.attachment_name, 'status', x.status,
        'buyer_name', x.buyer_name, 'is_fifty', x.is_fifty) ORDER BY x.proposal_date DESC)
      FROM public.purchase_proposals x
      WHERE x.proposal_date >= d0 AND x.proposal_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'captured_at', x.captured_at, 'property_value', x.property_value, 'is_fifty', x.is_fifty)
        ORDER BY x.captured_at DESC)
      FROM public.property_captures x
      WHERE x.approval_status = 'approved' AND x.captured_at >= (d0 + interval '5 days') AND x.captured_at < (d1 + interval '5 days')
        AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id OR _broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$function$;
