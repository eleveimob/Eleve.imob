-- Anexos de propostas devem acompanhar a mesma regra de visibilidade da proposta.
-- O gestor vê todos; o corretor vê a própria proposta/Fifty; o gerente só vê
-- propostas de corretores que efetivamente gerencia.

DROP POLICY IF EXISTS eleve_proposal_files_read ON storage.objects;

CREATE POLICY eleve_proposal_files_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'proposal-files'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1
      FROM public.purchase_proposals proposal
      WHERE proposal.attachment_path = storage.objects.name
        AND (
          proposal.broker_id = public.current_broker_id()
          OR proposal.fifty_broker_id = public.current_broker_id()
          OR public.manager_can_read_proposal_file(storage.objects.name)
        )
    )
  )
);
