-- ELEVE: somente Arthur Barcellos possui acesso administrativo global.
-- Usuários secundários são sempre corretores e só podem consultar seus próprios dados.
-- Menus permitidos no frontend para corretores: Dashboard, Vendas, Captações e Financeiro.

-- =========================================================
-- 1. AUTORIDADE ÚNICA DO SISTEMA
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_admin(
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = _user_id
      AND lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_broker_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.broker_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.approved = true
    AND coalesce(p.access_status, 'approved') = 'approved'
  LIMIT 1;
$$;

-- =========================================================
-- 2. GARANTE COLUNAS DO FLUXO DE ACESSO
-- =========================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS access_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS assigned_role text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- =========================================================
-- 3. NOVOS CADASTROS SEMPRE ENTRAM COMO USUÁRIOS SECUNDÁRIOS
-- =========================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    approved,
    access_status,
    assigned_role,
    broker_id
  )
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.email,
    CASE WHEN lower(trim(coalesce(NEW.email, ''))) = 'arthur.barcellos@live.com' THEN true ELSE false END,
    CASE WHEN lower(trim(coalesce(NEW.email, ''))) = 'arthur.barcellos@live.com' THEN 'approved' ELSE 'pending' END,
    CASE WHEN lower(trim(coalesce(NEW.email, ''))) = 'arthur.barcellos@live.com' THEN 'manager' ELSE NULL END,
    NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = COALESCE(public.profiles.full_name, EXCLUDED.full_name),
    email = COALESCE(public.profiles.email, EXCLUDED.email);

  DELETE FROM public.user_roles WHERE user_id = NEW.id;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    NEW.id,
    CASE
      WHEN lower(trim(coalesce(NEW.email, ''))) = 'arthur.barcellos@live.com'
        THEN 'admin'::public.app_role
      ELSE 'viewer'::public.app_role
    END
  )
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

-- =========================================================
-- 4. CORRIGE CONTAS JÁ EXISTENTES
-- =========================================================

DO $$
DECLARE
  arthur_id uuid;
  profile_row record;
  resolved_broker_id uuid;
BEGIN
  SELECT u.id
  INTO arthur_id
  FROM auth.users u
  WHERE lower(trim(coalesce(u.email, ''))) = 'arthur.barcellos@live.com'
  ORDER BY u.created_at
  LIMIT 1;

  -- Nenhum usuário secundário mantém admin/manager.
  DELETE FROM public.user_roles ur
  USING auth.users u
  WHERE ur.user_id = u.id
    AND lower(trim(coalesce(u.email, ''))) <> 'arthur.barcellos@live.com'
    AND ur.role::text IN ('admin', 'manager');

  -- Todo usuário secundário fica tecnicamente como viewer.
  INSERT INTO public.user_roles (user_id, role)
  SELECT u.id, 'viewer'::public.app_role
  FROM auth.users u
  WHERE lower(trim(coalesce(u.email, ''))) <> 'arthur.barcellos@live.com'
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Arthur é a única conta administrativa.
  IF arthur_id IS NOT NULL THEN
    DELETE FROM public.user_roles WHERE user_id = arthur_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (arthur_id, 'admin'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.profiles
    SET approved = true,
        access_status = 'approved',
        assigned_role = 'manager',
        broker_id = NULL,
        approved_at = COALESCE(approved_at, now()),
        approved_by = COALESCE(approved_by, arthur_id),
        reviewed_at = COALESCE(reviewed_at, now()),
        reviewed_by = COALESCE(reviewed_by, arthur_id)
    WHERE id = arthur_id;
  END IF;

  -- Contas secundárias aprovadas são sempre corretores.
  FOR profile_row IN
    SELECT p.id, p.full_name, p.email, p.broker_id
    FROM public.profiles p
    WHERE p.approved = true
      AND (arthur_id IS NULL OR p.id <> arthur_id)
  LOOP
    resolved_broker_id := profile_row.broker_id;

    IF resolved_broker_id IS NULL AND NULLIF(trim(coalesce(profile_row.email, '')), '') IS NOT NULL THEN
      SELECT b.id
      INTO resolved_broker_id
      FROM public.brokers b
      WHERE lower(trim(coalesce(b.email, ''))) = lower(trim(profile_row.email))
      ORDER BY b.active DESC, b.created_at
      LIMIT 1;
    END IF;

    IF resolved_broker_id IS NULL AND NULLIF(trim(coalesce(profile_row.full_name, '')), '') IS NOT NULL THEN
      SELECT b.id
      INTO resolved_broker_id
      FROM public.brokers b
      WHERE lower(trim(b.name)) = lower(trim(profile_row.full_name))
      ORDER BY b.active DESC, b.created_at
      LIMIT 1;
    END IF;

    IF resolved_broker_id IS NULL THEN
      INSERT INTO public.brokers (name, email, active)
      VALUES (
        COALESCE(
          NULLIF(trim(profile_row.full_name), ''),
          split_part(COALESCE(profile_row.email, 'Corretor'), '@', 1)
        ),
        NULLIF(trim(coalesce(profile_row.email, '')), ''),
        true
      )
      RETURNING id INTO resolved_broker_id;
    END IF;

    UPDATE public.profiles
    SET assigned_role = 'broker',
        access_status = 'approved',
        broker_id = resolved_broker_id
    WHERE id = profile_row.id;
  END LOOP;

  -- Usuários não aprovados não carregam qualquer função privilegiada.
  UPDATE public.profiles
  SET assigned_role = NULL,
      broker_id = CASE WHEN approved THEN broker_id ELSE NULL END
  WHERE (arthur_id IS NULL OR id <> arthur_id)
    AND approved = false;
END $$;

-- =========================================================
-- 5. APROVAÇÃO: ARTHUR SÓ PODE AUTORIZAR CORRETORES
-- =========================================================

CREATE OR REPLACE FUNCTION public.review_user_access(
  _target_user_id uuid,
  _assigned_role text,
  _decision text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_name text;
  target_email text;
  resolved_broker_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente Arthur Barcellos pode revisar acessos.';
  END IF;

  IF _target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'A conta principal não pode revisar o próprio acesso.';
  END IF;

  IF _decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decisão de acesso inválida.';
  END IF;

  SELECT p.full_name, p.email
  INTO target_name, target_email
  FROM public.profiles p
  WHERE p.id = _target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.';
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal não pode ser alterada por este fluxo.';
  END IF;

  IF _decision = 'reject' THEN
    DELETE FROM public.user_roles WHERE user_id = _target_user_id;
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, 'viewer'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.profiles
    SET approved = false,
        access_status = 'rejected',
        assigned_role = NULL,
        broker_id = NULL,
        reviewed_at = now(),
        reviewed_by = auth.uid()
    WHERE id = _target_user_id;
    RETURN;
  END IF;

  IF _assigned_role IS DISTINCT FROM 'broker' THEN
    RAISE EXCEPTION 'Usuários secundários só podem ser autorizados como corretores.';
  END IF;

  IF NULLIF(trim(coalesce(target_email, '')), '') IS NOT NULL THEN
    SELECT b.id
    INTO resolved_broker_id
    FROM public.brokers b
    WHERE lower(trim(coalesce(b.email, ''))) = lower(trim(target_email))
    ORDER BY b.active DESC, b.created_at
    LIMIT 1;
  END IF;

  IF resolved_broker_id IS NULL AND NULLIF(trim(coalesce(target_name, '')), '') IS NOT NULL THEN
    SELECT b.id
    INTO resolved_broker_id
    FROM public.brokers b
    WHERE lower(trim(b.name)) = lower(trim(target_name))
    ORDER BY b.active DESC, b.created_at
    LIMIT 1;
  END IF;

  IF resolved_broker_id IS NULL THEN
    INSERT INTO public.brokers (name, email, active)
    VALUES (
      COALESCE(NULLIF(trim(target_name), ''), split_part(COALESCE(target_email, 'Corretor'), '@', 1)),
      NULLIF(trim(coalesce(target_email, '')), ''),
      true
    )
    RETURNING id INTO resolved_broker_id;
  ELSE
    UPDATE public.brokers
    SET email = COALESCE(email, NULLIF(trim(coalesce(target_email, '')), '')),
        active = true,
        updated_at = now()
    WHERE id = resolved_broker_id;
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _target_user_id;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (_target_user_id, 'viewer'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  UPDATE public.profiles
  SET approved = true,
      access_status = 'approved',
      assigned_role = 'broker',
      broker_id = resolved_broker_id,
      approved_at = now(),
      approved_by = auth.uid(),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _target_user_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.review_user_access(uuid, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.review_user_access(uuid, text, text) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 6. PROFILES: PRÓPRIO PERFIL OU ARTHUR
-- =========================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own profile read" ON public.profiles;
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
DROP POLICY IF EXISTS "profiles read own or manager" ON public.profiles;
DROP POLICY IF EXISTS "profiles manager update" ON public.profiles;
DROP POLICY IF EXISTS "profiles own basic update" ON public.profiles;

CREATE POLICY "profiles strict read"
ON public.profiles
FOR SELECT TO authenticated
USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "profiles arthur update"
ON public.profiles
FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 7. USER_ROLES: SOMENTE PRÓPRIO PAPEL OU ARTHUR
-- =========================================================

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "roles readable" ON public.user_roles;
DROP POLICY IF EXISTS "user roles strict read" ON public.user_roles;

CREATE POLICY "user roles strict read"
ON public.user_roles
FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

-- =========================================================
-- 8. BROKERS: CORRETOR SÓ VÊ A PRÓPRIA FICHA
-- =========================================================

ALTER TABLE public.brokers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "brokers read" ON public.brokers;
DROP POLICY IF EXISTS "brokers insert" ON public.brokers;
DROP POLICY IF EXISTS "brokers update" ON public.brokers;
DROP POLICY IF EXISTS "brokers delete" ON public.brokers;
DROP POLICY IF EXISTS "brokers strict read" ON public.brokers;
DROP POLICY IF EXISTS "brokers arthur insert" ON public.brokers;
DROP POLICY IF EXISTS "brokers arthur update" ON public.brokers;
DROP POLICY IF EXISTS "brokers arthur delete" ON public.brokers;

CREATE POLICY "brokers strict read"
ON public.brokers
FOR SELECT TO authenticated
USING (public.is_admin() OR id = public.current_broker_id());

CREATE POLICY "brokers arthur insert"
ON public.brokers
FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

CREATE POLICY "brokers arthur update"
ON public.brokers
FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "brokers arthur delete"
ON public.brokers
FOR DELETE TO authenticated
USING (public.is_admin());

-- =========================================================
-- 9. VENDAS: SOMENTE PRÓPRIAS VENDAS OU ARTHUR
-- =========================================================

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales read" ON public.sales;
DROP POLICY IF EXISTS "sales manager or own broker read" ON public.sales;
DROP POLICY IF EXISTS "sales insert" ON public.sales;
DROP POLICY IF EXISTS "sales update" ON public.sales;
DROP POLICY IF EXISTS "sales delete" ON public.sales;
DROP POLICY IF EXISTS "sales manager write" ON public.sales;
DROP POLICY IF EXISTS "sales arthur read or own" ON public.sales;
DROP POLICY IF EXISTS "sales arthur insert" ON public.sales;
DROP POLICY IF EXISTS "sales arthur update" ON public.sales;
DROP POLICY IF EXISTS "sales arthur delete" ON public.sales;

CREATE POLICY "sales arthur read or own"
ON public.sales
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

CREATE POLICY "sales arthur insert"
ON public.sales
FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

CREATE POLICY "sales arthur update"
ON public.sales
FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "sales arthur delete"
ON public.sales
FOR DELETE TO authenticated
USING (public.is_admin());

-- =========================================================
-- 10. METAS INDIVIDUAIS: SOMENTE A PRÓPRIA OU ARTHUR
-- =========================================================

ALTER TABLE public.monthly_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "goals read approved" ON public.monthly_goals;
DROP POLICY IF EXISTS "goals manager write" ON public.monthly_goals;
DROP POLICY IF EXISTS "goals manager or own broker read" ON public.monthly_goals;
DROP POLICY IF EXISTS "goals strict read" ON public.monthly_goals;
DROP POLICY IF EXISTS "goals arthur write" ON public.monthly_goals;

CREATE POLICY "goals strict read"
ON public.monthly_goals
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

CREATE POLICY "goals arthur write"
ON public.monthly_goals
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 11. CAPTAÇÕES: SOMENTE AS PRÓPRIAS OU ARTHUR
-- =========================================================

ALTER TABLE public.property_captures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "captures read approved" ON public.property_captures;
DROP POLICY IF EXISTS "captures manager write" ON public.property_captures;
DROP POLICY IF EXISTS "captures manager or own broker read" ON public.property_captures;
DROP POLICY IF EXISTS "captures strict read" ON public.property_captures;
DROP POLICY IF EXISTS "captures arthur write" ON public.property_captures;

CREATE POLICY "captures strict read"
ON public.property_captures
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

CREATE POLICY "captures arthur write"
ON public.property_captures
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 12. METAS DA EMPRESA: SOMENTE ARTHUR
-- =========================================================

ALTER TABLE public.company_monthly_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company goals read" ON public.company_monthly_goals;
DROP POLICY IF EXISTS "company goals manager write" ON public.company_monthly_goals;
DROP POLICY IF EXISTS "company goals arthur read" ON public.company_monthly_goals;
DROP POLICY IF EXISTS "company goals arthur write" ON public.company_monthly_goals;

CREATE POLICY "company goals arthur read"
ON public.company_monthly_goals
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "company goals arthur write"
ON public.company_monthly_goals
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 13. OPORTUNIDADES: SOMENTE ARTHUR
-- =========================================================

ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "opportunities read" ON public.opportunities;
DROP POLICY IF EXISTS "opportunities manager write" ON public.opportunities;
DROP POLICY IF EXISTS "opportunities arthur read" ON public.opportunities;
DROP POLICY IF EXISTS "opportunities arthur write" ON public.opportunities;

CREATE POLICY "opportunities arthur read"
ON public.opportunities
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "opportunities arthur write"
ON public.opportunities
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 14. ROLETA/PRESENÇA: SOMENTE ARTHUR
-- =========================================================

ALTER TABLE public.attendance_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "attendance read" ON public.attendance_days;
DROP POLICY IF EXISTS "attendance days manager write" ON public.attendance_days;
DROP POLICY IF EXISTS "attendance entries read" ON public.attendance_entries;
DROP POLICY IF EXISTS "attendance entries manager write" ON public.attendance_entries;
DROP POLICY IF EXISTS "attendance history read" ON public.attendance_status_history;
DROP POLICY IF EXISTS "attendance history manager write" ON public.attendance_status_history;
DROP POLICY IF EXISTS "attendance days arthur" ON public.attendance_days;
DROP POLICY IF EXISTS "attendance entries arthur" ON public.attendance_entries;
DROP POLICY IF EXISTS "attendance history arthur" ON public.attendance_status_history;

CREATE POLICY "attendance days arthur"
ON public.attendance_days
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "attendance entries arthur"
ON public.attendance_entries
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "attendance history arthur"
ON public.attendance_status_history
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- =========================================================
-- 15. FINANCEIRO INTERNO: TABELAS BRUTAS SOMENTE ARTHUR
-- =========================================================

ALTER TABLE public.financial_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial manager read" ON public.financial_payments;
DROP POLICY IF EXISTS "financial manager write" ON public.financial_payments;
DROP POLICY IF EXISTS "financial arthur read" ON public.financial_payments;
DROP POLICY IF EXISTS "financial arthur write" ON public.financial_payments;

CREATE POLICY "financial arthur read"
ON public.financial_payments
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "financial arthur write"
ON public.financial_payments
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

ALTER TABLE public.financial_payment_resets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial reset audit manager read" ON public.financial_payment_resets;
DROP POLICY IF EXISTS "financial reset audit arthur read" ON public.financial_payment_resets;

CREATE POLICY "financial reset audit arthur read"
ON public.financial_payment_resets
FOR SELECT TO authenticated
USING (public.is_admin());

-- =========================================================
-- 16. CONSULTA FINANCEIRA PRIVADA DO CORRETOR
-- Retorna SOMENTE a parcela pertencente ao usuário autenticado.
-- Não retorna comissão total, resultado ELEVE ou valores de terceiros.
-- =========================================================

CREATE OR REPLACE FUNCTION public.my_financial_results(
  _year integer,
  _month integer DEFAULT NULL
)
RETURNS TABLE(
  payment_id uuid,
  sale_id uuid,
  property_code text,
  sale_date date,
  payment_status text,
  paid_at timestamptz,
  roles text[],
  own_amount numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT public.current_broker_id() AS broker_id
  )
  SELECT
    fp.id AS payment_id,
    s.id AS sale_id,
    s.property_code,
    s.sale_date,
    fp.payment_status,
    fp.paid_at,
    array_remove(ARRAY[
      CASE WHEN fp.seller_broker_id = me.broker_id THEN 'Corretor vendedor' END,
      CASE WHEN fp.captor_broker_id = me.broker_id THEN 'Captador' END,
      CASE WHEN fp.manager_broker_id = me.broker_id THEN 'Gerente' END
    ], NULL)::text[] AS roles,
    (
      CASE WHEN fp.seller_broker_id = me.broker_id THEN fp.seller_amount ELSE 0 END
      + CASE WHEN fp.captor_broker_id = me.broker_id THEN fp.captor_amount ELSE 0 END
      + CASE WHEN fp.manager_broker_id = me.broker_id THEN fp.manager_amount ELSE 0 END
    )::numeric AS own_amount
  FROM public.financial_payments fp
  JOIN public.sales s ON s.id = fp.sale_id
  CROSS JOIN me
  WHERE me.broker_id IS NOT NULL
    AND (
      fp.seller_broker_id = me.broker_id
      OR fp.captor_broker_id = me.broker_id
      OR fp.manager_broker_id = me.broker_id
    )
    AND extract(year from s.sale_date)::integer = _year
    AND (_month IS NULL OR extract(month from s.sale_date)::integer = _month)
  ORDER BY s.sale_date DESC, fp.created_at DESC;
$$;

DO $g$ BEGIN IF to_regprocedure('public.my_financial_results(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_financial_results(integer, integer) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 17. RANKING RPC NÃO PODE VAZAR RESULTADOS ENTRE CORRETORES
-- Arthur recebe todos. Corretor recebe somente a própria linha.
-- =========================================================

CREATE OR REPLACE FUNCTION public.ranking_summary(
  _year integer,
  _month integer DEFAULT NULL
)
RETURNS TABLE(
  broker_id uuid,
  signed_count bigint,
  signed_vgv numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    b.id,
    count(s.id) FILTER (WHERE s.status = 'signed') AS signed_count,
    coalesce(sum(s.sale_value) FILTER (WHERE s.status = 'signed'), 0) AS signed_vgv
  FROM public.brokers b
  LEFT JOIN public.sales s
    ON s.broker_id = b.id
   AND extract(year from s.sale_date)::integer = _year
   AND (_month IS NULL OR extract(month from s.sale_date)::integer = _month)
  WHERE b.active
    AND (
      public.is_admin()
      OR b.id = public.current_broker_id()
    )
  GROUP BY b.id;
$$;

DO $g$ BEGIN IF to_regprocedure('public.ranking_summary(integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.ranking_summary(integer, integer) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 18. FUNÇÕES FINANCEIRAS ADMINISTRATIVAS CONTINUAM EXISTINDO,
-- MAS public.is_admin() AGORA RECONHECE EXCLUSIVAMENTE ARTHUR.
-- Portanto nenhum usuário secundário consegue gerar, autorizar ou desfazer pagamentos.
-- =========================================================

SELECT
  'PRIVACIDADE E ACESSO ARTHUR-ONLY INSTALADOS COM SUCESSO' AS resultado;
