-- O corretor da venda (e o parceiro Fifty / vendedores parceiros) abre o contrato anexado da própria venda ou locação, mesmo que o arquivo tenha sido enviado
-- por outra conta (antes só abria quem enviou o arquivo, a pasta do arquivo é o id de quem enviou). Captador, gerente e coordenação NÃO ganham acesso ao arquivo.
DROP POLICY IF EXISTS eleve_contract_download_participant ON storage.objects;
CREATE POLICY eleve_contract_download_participant ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'sale-contracts'
  AND (
    EXISTS (SELECT 1 FROM public.sales s
            WHERE s.contract_path = storage.objects.name
              AND (s.broker_id = public.current_broker_id() OR s.fifty_broker_id = public.current_broker_id() OR public.current_broker_id() = ANY (coalesce(s.seller_partner_ids, '{}'))))
    OR EXISTS (SELECT 1 FROM public.rentals r
               WHERE r.contract_path = storage.objects.name
                 AND (r.broker_id = public.current_broker_id() OR public.current_broker_id() = ANY (coalesce(r.partner_broker_ids, '{}'))))
  )
);
