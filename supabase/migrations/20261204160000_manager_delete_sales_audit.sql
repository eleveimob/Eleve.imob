-- Gerente e subgerente excluem as próprias vendas e as da equipe. Toda exclusão de venda (de qualquer pessoa)
-- fica registrada em sale_deletion_audit, que só o gestor lê e ninguém altera pela aplicação.
CREATE TABLE IF NOT EXISTS public.sale_deletion_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deleted_at timestamptz NOT NULL DEFAULT now(),
  actor uuid,
  actor_name text,
  actor_role text,
  reason text,
  sale_id uuid NOT NULL,
  property_code text,
  broker_name text,
  sale_value numeric,
  sale_date date,
  status text,
  snapshot jsonb NOT NULL
);
ALTER TABLE public.sale_deletion_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sale_deletion_audit FROM anon, authenticated;
GRANT SELECT ON public.sale_deletion_audit TO authenticated;
DROP POLICY IF EXISTS "sale deletion audit gestor" ON public.sale_deletion_audit;
CREATE POLICY "sale deletion audit gestor" ON public.sale_deletion_audit FOR SELECT TO authenticated
  USING (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.audit_sale_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.sale_deletion_audit (actor, actor_name, actor_role, reason, sale_id, property_code, broker_name, sale_value, sale_date, status, snapshot)
  VALUES (
    auth.uid(),
    (SELECT p.full_name FROM public.profiles p WHERE p.id = auth.uid()),
    CASE WHEN public.is_admin(auth.uid()) THEN 'gestor' ELSE public.eleve_role() END,
    nullif(current_setting('eleve.delete_reason', true), ''),
    OLD.id, OLD.property_code,
    (SELECT b.name FROM public.brokers b WHERE b.id = OLD.broker_id),
    OLD.sale_value, OLD.sale_date, OLD.status::text, to_jsonb(OLD)
  );
  RETURN OLD;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.audit_sale_deletion()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.audit_sale_deletion() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DROP TRIGGER IF EXISTS sales_audit_deletion ON public.sales;
CREATE TRIGGER sales_audit_deletion AFTER DELETE ON public.sales FOR EACH ROW EXECUTE FUNCTION public.audit_sale_deletion();

CREATE OR REPLACE FUNCTION public.manager_delete_sale(_sale_id uuid, _reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.eleve_is_team_manager('sales'), false)
     OR NOT EXISTS (SELECT 1 FROM public.sale_decider_users(_sale_id) u WHERE u.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você só exclui as suas vendas e as da sua equipe.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_payments f WHERE f.sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Esta venda já tem pagamento no Financeiro. Peça a exclusão ao gestor.';
  END IF;
  PERFORM set_config('eleve.delete_reason', left(trim(coalesce(_reason, '')), 500), true);
  DELETE FROM public.sales WHERE id = _sale_id;
  PERFORM set_config('eleve.delete_reason', '', true);
END $$;
DO $g$ BEGIN IF to_regprocedure('public.manager_delete_sale(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_delete_sale(uuid, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_delete_sale(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_delete_sale(uuid, text) TO authenticated'; END IF; END $g$;
