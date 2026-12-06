-- ELEVE: Central de Contratos e histórico mensal.
-- Somente a conta principal arthur.barcellos@live.com possui acesso.
-- Seguro para executar mais de uma vez no Lovable Cloud.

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

CREATE TABLE IF NOT EXISTS public.generated_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_type text NOT NULL,
  title text NOT NULL,
  primary_party text NOT NULL,
  secondary_party text NOT NULL,
  reference text,
  amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  contract_snapshot jsonb,
  generated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  generated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT generated_contracts_type_check
    CHECK (
      contract_type IN (
        'cash',
        'under_construction',
        'financing',
        'direct_installment',
        'service',
        'termination'
      )
    )
);

ALTER TABLE public.generated_contracts
  ADD COLUMN IF NOT EXISTS contract_type text,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS primary_party text,
  ADD COLUMN IF NOT EXISTS secondary_party text,
  ADD COLUMN IF NOT EXISTS reference text,
  ADD COLUMN IF NOT EXISTS amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS contract_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS generated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS generated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.generated_contracts
  DROP CONSTRAINT IF EXISTS generated_contracts_type_check;

ALTER TABLE public.generated_contracts
  ADD CONSTRAINT generated_contracts_type_check
  CHECK (
    contract_type IN (
      'cash',
      'under_construction',
      'financing',
      'direct_installment',
      'service',
      'termination'
    )
  );

CREATE INDEX IF NOT EXISTS generated_contracts_generated_at_idx
  ON public.generated_contracts(generated_at DESC);

CREATE INDEX IF NOT EXISTS generated_contracts_type_date_idx
  ON public.generated_contracts(contract_type, generated_at DESC);

ALTER TABLE public.generated_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "generated contracts arthur read"
ON public.generated_contracts;
CREATE POLICY "generated contracts arthur read"
ON public.generated_contracts
FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "generated contracts arthur insert"
ON public.generated_contracts;
CREATE POLICY "generated contracts arthur insert"
ON public.generated_contracts
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_admin()
  AND (generated_by IS NULL OR generated_by = auth.uid())
);

DROP POLICY IF EXISTS "generated contracts arthur update"
ON public.generated_contracts;
CREATE POLICY "generated contracts arthur update"
ON public.generated_contracts
FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "generated contracts arthur delete"
ON public.generated_contracts;
CREATE POLICY "generated contracts arthur delete"
ON public.generated_contracts
FOR DELETE
TO authenticated
USING (public.is_admin());

REVOKE ALL ON public.generated_contracts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.generated_contracts TO authenticated;
GRANT ALL ON public.generated_contracts TO service_role;

SELECT 'CENTRAL DE CONTRATOS E HISTORICO MENSAL INSTALADOS COM SUCESSO' AS resultado;
