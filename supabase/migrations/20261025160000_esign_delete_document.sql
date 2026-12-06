-- Excluir contratos de assinatura eletrônica (somente quem pode ver o documento: gestor ou o próprio criador).
CREATE OR REPLACE FUNCTION public.esign_delete_document(_document_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Faça login para continuar.' USING ERRCODE = '42501'; END IF;
  IF NOT public.esign_can_see(_document_id) THEN RAISE EXCEPTION 'Você não pode excluir este documento.' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.esign_documents WHERE id = _document_id;
END;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.esign_delete_document(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_delete_document(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.esign_delete_document(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.esign_delete_document(uuid) TO authenticated'; END IF; END $g$;
