-- 1) Certidões: o corretor não conseguia CRIAR um dossiê. O INSERT devolve a linha criada (RETURNING) e a política de leitura chamava uma função que consulta a própria
--    tabela: a função não enxerga a linha recém-inserida na mesma instrução e a política recusava ("violates row-level security"). A leitura agora usa a condição direto na linha.
DROP POLICY IF EXISTS certificate_dossiers_read ON public.certificate_dossiers;
CREATE POLICY certificate_dossiers_read ON public.certificate_dossiers FOR SELECT TO authenticated
USING (
  public.is_admin() OR public.eleve_staff_can('sales', true)
  OR (public.has_page_access('sales', false) AND broker_id IS NOT NULL AND broker_id = public.current_broker_id())
);

-- 2) Propostas: o corretor via o botão "Editar" mas o gatilho só deixava mudar o status ("O corretor só pode alterar o status da proposta por esta operação").
--    Agora o corretor edita os dados da PRÓPRIA proposta (valores, imóvel, proponente, condições, anexo...). Continuam protegidos: o corretor responsável, quem criou, o vínculo com lead/documento do lead
--    e trocar uma venda/locação já vinculada (vincular a primeira vez, ao registrar a venda a partir da proposta aceita, é permitido).
CREATE OR REPLACE FUNCTION public.guard_broker_proposal_status_update()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
  IF public.eleve_role() IN ('corretor', 'broker') AND coalesce(current_setting('eleve.proposal_kind_mark', true), '') <> 'on' THEN
    IF NEW.broker_id IS DISTINCT FROM OLD.broker_id OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.lead_id IS DISTINCT FROM OLD.lead_id OR NEW.lead_document_id IS DISTINCT FROM OLD.lead_document_id
       OR (OLD.sale_id IS NOT NULL AND NEW.sale_id IS DISTINCT FROM OLD.sale_id)
       OR (OLD.rental_id IS NOT NULL AND NEW.rental_id IS DISTINCT FROM OLD.rental_id) THEN
      RAISE EXCEPTION 'Corretor responsável, criador e vínculos já feitos da proposta só a gerência altera.';
    END IF;
  END IF;
  IF NEW.status = 'aceita' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.lead_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.lead_id = NEW.lead_id AND d.kind = 'owner_signed_proposal') THEN
    RAISE EXCEPTION 'Anexe a proposta assinada pelo proprietário ao lead antes de aceitar.';
  END IF;
  RETURN NEW;
END $function$;
