-- Excluir captação. Quem pode (decisão registrada em docs/captacao-aprovacao.md):
--  * Gestor: qualquer captação (a aprovada muda ranking e metas; a tela avisa);
--  * corretor dono e gerente da equipe do corretor: só captação que AINDA NÃO conta (pendente ou recusada).
-- Tudo passa por esta função (não há política de DELETE para corretor ou gerente). A exclusão fica na trilha capture_approval_audit
-- (evento 'deleted', quem, papel, motivo). Os dados do proprietário e os acessos ligados à captação saem em cascata (já era assim);
-- vendas ligadas ficam sem o vínculo (sales.capture_id vira nulo). Idempotente.
ALTER TABLE public.capture_approval_audit DROP CONSTRAINT IF EXISTS capture_approval_audit_event_check;
ALTER TABLE public.capture_approval_audit ADD CONSTRAINT capture_approval_audit_event_check
  CHECK (event IN ('registered', 'approved', 'rejected', 'reset_to_pending', 'backfill_approved', 'deleted'));

CREATE OR REPLACE FUNCTION public.delete_capture(_capture_id uuid, _reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  c public.property_captures%ROWTYPE;
  admin boolean := coalesce(public.is_admin(), false);
  mine boolean;
  team boolean;
  clean text := left(btrim(coalesce(_reason, '')), 300);
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.property_captures WHERE id = _capture_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Captação não encontrada.'; END IF;
  mine := c.broker_id IS NOT NULL AND c.broker_id = public.eleve_approved_broker_id();
  team := public.eleve_is_team_manager('captures', true) AND c.broker_id = ANY (public.eleve_team_broker_ids());
  IF NOT (admin OR mine OR team) THEN RAISE EXCEPTION 'Você não pode excluir esta captação.' USING ERRCODE = '42501'; END IF;
  IF NOT admin AND c.approval_status = 'approved' THEN
    RAISE EXCEPTION 'Captação aprovada já conta nos resultados: só o Gestor pode excluir.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.capture_approval_audit (capture_id, event, from_status, to_status, actor_user_id, actor_role, reason)
  VALUES (c.id, 'deleted', c.approval_status, 'deleted', (SELECT auth.uid()), CASE WHEN admin THEN 'gestor' WHEN team THEN 'gerente' ELSE 'corretor' END,
          nullif(btrim(coalesce('Imóvel ' || c.property_code || '. ', '') || clean), ''));
  DELETE FROM public.property_captures WHERE id = c.id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.delete_capture(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.delete_capture(uuid, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.delete_capture(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.delete_capture(uuid, text) TO authenticated'; END IF; END $g$;
