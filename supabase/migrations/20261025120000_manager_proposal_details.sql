-- Gerentes veem os detalhes e o documento anexo das propostas dos corretores que gerenciam.
CREATE OR REPLACE FUNCTION public.manager_can_read_proposal_file(_name text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.purchase_proposals p
    WHERE p.attachment_path = _name
      AND (public.eleve_manages_broker(p.broker_id)
           OR (p.fifty_broker_id IS NOT NULL AND public.eleve_manages_broker(p.fifty_broker_id)))
  );
$$;
DO $g$ BEGIN IF to_regprocedure('public.manager_can_read_proposal_file(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_can_read_proposal_file(text) FROM public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_can_read_proposal_file(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_can_read_proposal_file(text) TO authenticated'; END IF; END $g$;

DROP POLICY IF EXISTS eleve_proposal_files_read ON storage.objects;
CREATE POLICY eleve_proposal_files_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'proposal-files'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (SELECT 1 FROM public.purchase_proposals p WHERE p.attachment_path = objects.name)
    OR public.manager_can_read_proposal_file(name)
  )
);

CREATE OR REPLACE FUNCTION public.manager_broker_detail(_broker_id uuid, _year integer, _month integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  d0 date := make_date(_year, _month, 1);
  d1 date := (make_date(_year, _month, 1) + interval '1 month')::date;
  result jsonb;
BEGIN
  IF NOT public.eleve_manages_broker(_broker_id) THEN
    RAISE EXCEPTION 'Você não gerencia este corretor.' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'broker', (SELECT jsonb_build_object('id', b.id, 'name', b.name, 'photo_url', b.photo_url) FROM public.brokers b WHERE b.id = _broker_id),
    'sales', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'sale_date', x.sale_date, 'sale_value', x.sale_value, 'status', x.status, 'is_fifty', x.is_fifty, 'buyer_name', x.buyer_name) ORDER BY x.sale_date DESC)
      FROM public.sales x WHERE x.sale_date >= d0 AND x.sale_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'property_address', x.property_address, 'proposal_date', x.proposal_date, 'offered_value', x.offered_value, 'asking_value', x.asking_value, 'down_payment', x.down_payment, 'payment_terms', x.payment_terms, 'valid_until', x.valid_until, 'seller_name', x.seller_name, 'notes', x.notes, 'attachment_path', x.attachment_path, 'attachment_name', x.attachment_name, 'status', x.status, 'buyer_name', x.buyer_name, 'is_fifty', x.is_fifty) ORDER BY x.proposal_date DESC)
      FROM public.purchase_proposals x WHERE x.proposal_date >= d0 AND x.proposal_date < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id)), '[]'::jsonb),
    'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'property_code', x.property_code, 'captured_at', x.captured_at, 'property_value', x.property_value, 'is_fifty', x.is_fifty) ORDER BY x.captured_at DESC)
      FROM public.property_captures x WHERE x.captured_at >= d0 AND x.captured_at < d1 AND (x.broker_id = _broker_id OR x.fifty_broker_id = _broker_id OR _broker_id = ANY (COALESCE(x.co_broker_ids, '{}')))), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$function$;
