-- Gerente e subgerente: avisados das vendas da equipe, aprovam e marcam como assinada (inclusive as próprias).
-- Não amplia o RLS de sales: a leitura da fila e a decisão passam por funções restritas, sem comissão.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS manager_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS manager_approved_by uuid,
  ADD COLUMN IF NOT EXISTS signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS signed_by uuid;

-- Ninguém forja a aprovação nem a assinatura por um UPDATE direto; mudar os dados principais derruba a aprovação.
CREATE OR REPLACE FUNCTION public.protect_sale_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND coalesce(current_setting('eleve.sale_decision', true), '') <> 'on' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.manager_approved_at := NULL; NEW.manager_approved_by := NULL; NEW.signed_at := NULL; NEW.signed_by := NULL;
    ELSE
      NEW.manager_approved_at := OLD.manager_approved_at; NEW.manager_approved_by := OLD.manager_approved_by;
      NEW.signed_at := OLD.signed_at; NEW.signed_by := OLD.signed_by;
      IF NOT public.is_admin() AND (NEW.sale_value IS DISTINCT FROM OLD.sale_value OR NEW.property_code IS DISTINCT FROM OLD.property_code
         OR NEW.sale_date IS DISTINCT FROM OLD.sale_date OR NEW.broker_id IS DISTINCT FROM OLD.broker_id
         OR NEW.fifty_broker_id IS DISTINCT FROM OLD.fifty_broker_id) THEN
        NEW.manager_approved_at := NULL; NEW.manager_approved_by := NULL;
      END IF;
    END IF;
  END IF;
  IF NEW.status::text <> 'signed' THEN
    NEW.signed_at := NULL; NEW.signed_by := NULL;
  ELSIF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.signed_at := now(); NEW.signed_by := auth.uid();
    ELSIF OLD.status::text <> 'signed' THEN
      NEW.signed_at := now(); NEW.signed_by := auth.uid();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS z_protect_sale_decision ON public.sales;
CREATE TRIGGER z_protect_sale_decision BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.protect_sale_decision();

-- Quem pode decidir uma venda: gerente/subgerente de equipe ativa de um dos vendedores, ou o próprio vendedor que é gerente.
CREATE OR REPLACE FUNCTION public.sale_decider_users(_sale_id uuid)
RETURNS TABLE (user_id uuid, is_seller boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, coalesce(p.broker_id IN (s.broker_id, s.fifty_broker_id), false)
  FROM public.sales s
  JOIN public.profiles p ON p.approved IS TRUE AND p.access_status = 'approved' AND p.assigned_role = 'gerente' AND p.broker_id IS NOT NULL
  WHERE s.id = _sale_id
    AND (p.broker_id = s.broker_id OR p.broker_id = s.fifty_broker_id OR EXISTS (
      SELECT 1 FROM public.management_teams t
      JOIN public.management_team_members m ON m.team_id = t.id
      WHERE t.active AND (p.broker_id = t.manager_broker_id OR p.broker_id = t.sub_manager_broker_id)
        AND (m.broker_id = s.broker_id OR m.broker_id = s.fifty_broker_id)))
$$;
DO $g$ BEGIN IF to_regprocedure('public.sale_decider_users(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.sale_decider_users(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.sale_decider_users(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.sale_decider_users(uuid) TO service_role'; END IF; END $g$;

-- Fila do gerente: pendentes de assinatura e vendas dos últimos 3 dias que ele pode decidir. Sem comissão.
CREATE OR REPLACE FUNCTION public.manager_sales_queue()
RETURNS TABLE (id uuid, broker_id uuid, fifty_broker_id uuid, is_fifty boolean, property_code text, sale_value numeric, sale_date date,
  status text, created_at timestamptz, buyer_name text, seller_name text, property_address text, has_contract boolean,
  manager_approved_at timestamptz, own boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, s.broker_id, s.fifty_broker_id, coalesce(s.is_fifty, false), s.property_code::text, s.sale_value::numeric, s.sale_date::date,
         s.status::text, s.created_at, s.buyer_name::text, s.seller_name::text, s.property_address::text, s.contract_path IS NOT NULL,
         s.manager_approved_at, d.is_seller
  FROM public.sales s
  CROSS JOIN LATERAL (SELECT u.is_seller FROM public.sale_decider_users(s.id) u WHERE u.user_id = auth.uid()) d
  WHERE public.eleve_is_team_manager('sales') AND s.status::text <> 'cancelled'
    AND (s.status::text = 'pending_signature' OR s.created_at > now() - interval '3 days')
  ORDER BY s.created_at DESC
$$;
DO $g$ BEGIN IF to_regprocedure('public.manager_sales_queue()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_sales_queue() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_sales_queue()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_sales_queue() TO authenticated'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.manager_decide_sale(_sale_id uuid, _action text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sale_row public.sales%ROWTYPE;
BEGIN
  IF _action IS NULL OR _action NOT IN ('approve', 'sign') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
  SELECT * INTO sale_row FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.eleve_is_team_manager('sales'), false)
     OR NOT EXISTS (SELECT 1 FROM public.sale_decider_users(_sale_id) u WHERE u.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você só decide as suas vendas e as da sua equipe.';
  END IF;
  IF sale_row.status::text = 'cancelled' THEN RAISE EXCEPTION 'Esta venda está caída (distrato).'; END IF;
  IF sale_row.status::text = 'signed' THEN RAISE EXCEPTION 'Esta venda já está assinada.'; END IF;
  PERFORM set_config('eleve.sale_decision', 'on', true);
  UPDATE public.sales SET
    manager_approved_at = coalesce(manager_approved_at, now()),
    manager_approved_by = coalesce(manager_approved_by, auth.uid()),
    status = CASE WHEN _action = 'sign' THEN 'signed'::public.sale_status ELSE status END
  WHERE id = _sale_id;
  PERFORM set_config('eleve.sale_decision', '', true);
  RETURN CASE WHEN _action = 'sign' THEN 'signed' ELSE 'approved' END;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.manager_decide_sale(uuid, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_decide_sale(uuid, text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_decide_sale(uuid, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_decide_sale(uuid, text) TO authenticated'; END IF; END $g$;
