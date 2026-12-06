-- ELEVE: cadastro privado ampliado de corretores.
-- Dados pessoais, bancários, endereço, nascimento e documento do CRECI
-- são acessíveis exclusivamente pela conta principal do gestor.

-- =========================================================
-- 1. AUTORIDADE ÚNICA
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

-- =========================================================
-- 2. DADOS PRIVADOS DO CORRETOR
-- =========================================================

CREATE TABLE IF NOT EXISTS public.broker_private_details (
  broker_id uuid PRIMARY KEY REFERENCES public.brokers(id) ON DELETE CASCADE,
  phone_primary text NOT NULL,
  phone_secondary text,
  birth_date date,
  instagram text,
  address_street text,
  address_number text,
  address_complement text,
  address_neighborhood text,
  address_city text,
  address_state text,
  address_zip text,
  bank_name text,
  bank_agency text,
  bank_account text,
  bank_cpf text,
  creci_document_data_url text,
  creci_document_name text,
  creci_document_mime text,
  creci_document_year integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.broker_private_details
  ADD COLUMN IF NOT EXISTS phone_primary text,
  ADD COLUMN IF NOT EXISTS phone_secondary text,
  ADD COLUMN IF NOT EXISTS birth_date date,
  ADD COLUMN IF NOT EXISTS instagram text,
  ADD COLUMN IF NOT EXISTS address_street text,
  ADD COLUMN IF NOT EXISTS address_number text,
  ADD COLUMN IF NOT EXISTS address_complement text,
  ADD COLUMN IF NOT EXISTS address_neighborhood text,
  ADD COLUMN IF NOT EXISTS address_city text,
  ADD COLUMN IF NOT EXISTS address_state text,
  ADD COLUMN IF NOT EXISTS address_zip text,
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_agency text,
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS bank_cpf text,
  ADD COLUMN IF NOT EXISTS creci_document_data_url text,
  ADD COLUMN IF NOT EXISTS creci_document_name text,
  ADD COLUMN IF NOT EXISTS creci_document_mime text,
  ADD COLUMN IF NOT EXISTS creci_document_year integer,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Migra o telefone antigo para a área privada antes de ocultá-lo da ficha pública.
INSERT INTO public.broker_private_details (
  broker_id,
  phone_primary
)
SELECT
  b.id,
  trim(b.phone)
FROM public.brokers b
WHERE NULLIF(trim(coalesce(b.phone, '')), '') IS NOT NULL
ON CONFLICT (broker_id) DO UPDATE
SET phone_primary = COALESCE(
  NULLIF(trim(public.broker_private_details.phone_primary), ''),
  EXCLUDED.phone_primary
);

-- O telefone passa a existir somente na área privada do gestor.
UPDATE public.brokers
SET phone = NULL
WHERE NULLIF(trim(coalesce(phone, '')), '') IS NOT NULL;

-- =========================================================
-- 3. VALIDAÇÕES
-- =========================================================

ALTER TABLE public.broker_private_details
  DROP CONSTRAINT IF EXISTS broker_private_birth_date_check,
  DROP CONSTRAINT IF EXISTS broker_private_state_check,
  DROP CONSTRAINT IF EXISTS broker_private_creci_year_check;

ALTER TABLE public.broker_private_details
  ADD CONSTRAINT broker_private_birth_date_check
    CHECK (birth_date IS NULL OR birth_date <= current_date),
  ADD CONSTRAINT broker_private_state_check
    CHECK (address_state IS NULL OR char_length(trim(address_state)) = 2),
  ADD CONSTRAINT broker_private_creci_year_check
    CHECK (creci_document_year IS NULL OR creci_document_year BETWEEN 2000 AND 2100);

CREATE INDEX IF NOT EXISTS broker_private_birth_date_idx
ON public.broker_private_details (birth_date)
WHERE birth_date IS NOT NULL;

-- =========================================================
-- 4. UPDATED_AT
-- =========================================================

CREATE OR REPLACE FUNCTION public.touch_broker_private_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS broker_private_touch
ON public.broker_private_details;

CREATE TRIGGER broker_private_touch
BEFORE UPDATE ON public.broker_private_details
FOR EACH ROW
EXECUTE FUNCTION public.touch_broker_private_updated_at();

-- =========================================================
-- 5. PRIVACIDADE: SOMENTE ARTHUR
-- =========================================================

ALTER TABLE public.broker_private_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "broker private manager only"
ON public.broker_private_details;

CREATE POLICY "broker private manager only"
ON public.broker_private_details
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

REVOKE ALL ON TABLE public.broker_private_details FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.broker_private_details TO authenticated;
GRANT ALL ON TABLE public.broker_private_details TO service_role;

-- =========================================================
-- 6. SALVAMENTO TRANSACIONAL DO CADASTRO COMPLETO
-- =========================================================

CREATE OR REPLACE FUNCTION public.save_broker_complete(
  _broker_id uuid,
  _public jsonb,
  _private jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  resolved_broker_id uuid;
  resolved_name text;
  resolved_email text;
  resolved_photo text;
  resolved_phone_primary text;
  resolved_phone_secondary text;
  resolved_birth_date date;
  resolved_state text;
  resolved_bank_cpf text;
  resolved_creci_data text;
  resolved_creci_name text;
  resolved_creci_mime text;
  resolved_creci_year integer;
  local_year integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente Arthur Barcellos pode alterar o cadastro administrativo dos corretores.';
  END IF;

  resolved_name := NULLIF(trim(coalesce(_public->>'name', '')), '');
  resolved_email := NULLIF(trim(coalesce(_public->>'email', '')), '');
  resolved_photo := NULLIF(trim(coalesce(_public->>'photo_url', '')), '');
  resolved_phone_primary := NULLIF(trim(coalesce(_private->>'phone_primary', '')), '');
  resolved_phone_secondary := NULLIF(trim(coalesce(_private->>'phone_secondary', '')), '');
  resolved_state := upper(NULLIF(trim(coalesce(_private->>'address_state', '')), ''));
  resolved_bank_cpf := NULLIF(trim(coalesce(_private->>'bank_cpf', '')), '');
  resolved_creci_data := NULLIF(trim(coalesce(_private->>'creci_document_data_url', '')), '');
  resolved_creci_name := NULLIF(trim(coalesce(_private->>'creci_document_name', '')), '');
  resolved_creci_mime := NULLIF(trim(coalesce(_private->>'creci_document_mime', '')), '');
  local_year := extract(year from (now() AT TIME ZONE 'America/Sao_Paulo'))::integer;

  IF resolved_name IS NULL OR char_length(resolved_name) < 2 THEN
    RAISE EXCEPTION 'Informe o nome completo do corretor.';
  END IF;

  IF resolved_phone_primary IS NULL
     OR char_length(regexp_replace(resolved_phone_primary, '\D', '', 'g')) < 8 THEN
    RAISE EXCEPTION 'Informe pelo menos um telefone válido para o corretor.';
  END IF;

  IF NULLIF(trim(coalesce(_private->>'birth_date', '')), '') IS NOT NULL THEN
    resolved_birth_date := (_private->>'birth_date')::date;
    IF resolved_birth_date > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
      RAISE EXCEPTION 'A data de nascimento não pode estar no futuro.';
    END IF;
  ELSE
    resolved_birth_date := NULL;
  END IF;

  IF resolved_state IS NOT NULL AND char_length(resolved_state) <> 2 THEN
    RAISE EXCEPTION 'Informe o estado com duas letras, por exemplo SP.';
  END IF;

  IF resolved_bank_cpf IS NOT NULL
     AND char_length(regexp_replace(resolved_bank_cpf, '\D', '', 'g')) <> 11 THEN
    RAISE EXCEPTION 'Informe um CPF bancário válido.';
  END IF;

  IF resolved_creci_data IS NOT NULL THEN
    resolved_creci_year := COALESCE(NULLIF(trim(coalesce(_private->>'creci_document_year', '')), '')::integer, local_year);

    IF resolved_creci_year <> local_year THEN
      RAISE EXCEPTION 'A carteira do CRECI precisa ser do ano vigente (%).', local_year;
    END IF;

    IF resolved_creci_mime NOT IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') THEN
      RAISE EXCEPTION 'Formato do documento do CRECI não permitido.';
    END IF;

    IF char_length(resolved_creci_data) > 6000000 THEN
      RAISE EXCEPTION 'O documento do CRECI é muito grande.';
    END IF;

    IF resolved_creci_mime = 'application/pdf'
       AND resolved_creci_data NOT LIKE 'data:application/pdf;base64,%' THEN
      RAISE EXCEPTION 'PDF do CRECI inválido.';
    END IF;

    IF resolved_creci_mime <> 'application/pdf'
       AND resolved_creci_data NOT LIKE 'data:image/%;base64,%' THEN
      RAISE EXCEPTION 'Imagem do CRECI inválida.';
    END IF;
  ELSE
    resolved_creci_name := NULL;
    resolved_creci_mime := NULL;
    resolved_creci_year := NULL;
  END IF;

  IF resolved_photo IS NOT NULL
     AND resolved_photo NOT LIKE 'data:image/%;base64,%'
     AND resolved_photo NOT LIKE 'http://%'
     AND resolved_photo NOT LIKE 'https://%' THEN
    RAISE EXCEPTION 'Foto de perfil inválida.';
  END IF;

  IF _broker_id IS NULL THEN
    INSERT INTO public.brokers (
      name,
      email,
      phone,
      photo_url,
      active
    )
    VALUES (
      left(resolved_name, 120),
      left(resolved_email, 255),
      NULL,
      resolved_photo,
      true
    )
    RETURNING id INTO resolved_broker_id;
  ELSE
    UPDATE public.brokers
    SET
      name = left(resolved_name, 120),
      email = left(resolved_email, 255),
      phone = NULL,
      photo_url = resolved_photo,
      updated_at = now()
    WHERE id = _broker_id
    RETURNING id INTO resolved_broker_id;

    IF resolved_broker_id IS NULL THEN
      RAISE EXCEPTION 'Corretor não encontrado.';
    END IF;
  END IF;

  INSERT INTO public.broker_private_details (
    broker_id,
    phone_primary,
    phone_secondary,
    birth_date,
    instagram,
    address_street,
    address_number,
    address_complement,
    address_neighborhood,
    address_city,
    address_state,
    address_zip,
    bank_name,
    bank_agency,
    bank_account,
    bank_cpf,
    creci_document_data_url,
    creci_document_name,
    creci_document_mime,
    creci_document_year
  )
  VALUES (
    resolved_broker_id,
    left(resolved_phone_primary, 40),
    left(resolved_phone_secondary, 40),
    resolved_birth_date,
    left(NULLIF(trim(coalesce(_private->>'instagram', '')), ''), 160),
    left(NULLIF(trim(coalesce(_private->>'address_street', '')), ''), 180),
    left(NULLIF(trim(coalesce(_private->>'address_number', '')), ''), 30),
    left(NULLIF(trim(coalesce(_private->>'address_complement', '')), ''), 120),
    left(NULLIF(trim(coalesce(_private->>'address_neighborhood', '')), ''), 120),
    left(NULLIF(trim(coalesce(_private->>'address_city', '')), ''), 120),
    resolved_state,
    left(NULLIF(trim(coalesce(_private->>'address_zip', '')), ''), 20),
    left(NULLIF(trim(coalesce(_private->>'bank_name', '')), ''), 120),
    left(NULLIF(trim(coalesce(_private->>'bank_agency', '')), ''), 40),
    left(NULLIF(trim(coalesce(_private->>'bank_account', '')), ''), 60),
    left(resolved_bank_cpf, 20),
    resolved_creci_data,
    left(resolved_creci_name, 180),
    resolved_creci_mime,
    resolved_creci_year
  )
  ON CONFLICT (broker_id) DO UPDATE
  SET
    phone_primary = EXCLUDED.phone_primary,
    phone_secondary = EXCLUDED.phone_secondary,
    birth_date = EXCLUDED.birth_date,
    instagram = EXCLUDED.instagram,
    address_street = EXCLUDED.address_street,
    address_number = EXCLUDED.address_number,
    address_complement = EXCLUDED.address_complement,
    address_neighborhood = EXCLUDED.address_neighborhood,
    address_city = EXCLUDED.address_city,
    address_state = EXCLUDED.address_state,
    address_zip = EXCLUDED.address_zip,
    bank_name = EXCLUDED.bank_name,
    bank_agency = EXCLUDED.bank_agency,
    bank_account = EXCLUDED.bank_account,
    bank_cpf = EXCLUDED.bank_cpf,
    creci_document_data_url = EXCLUDED.creci_document_data_url,
    creci_document_name = EXCLUDED.creci_document_name,
    creci_document_mime = EXCLUDED.creci_document_mime,
    creci_document_year = EXCLUDED.creci_document_year,
    updated_at = now();

  RETURN resolved_broker_id;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.save_broker_complete(uuid, jsonb, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.save_broker_complete(uuid, jsonb, jsonb) FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_broker_complete(uuid, jsonb, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.save_broker_complete(uuid, jsonb, jsonb) TO authenticated, service_role'; END IF; END $g$;

-- =========================================================
-- 7. ANIVERSÁRIOS DO DIA: SOMENTE GESTOR
-- =========================================================

CREATE OR REPLACE FUNCTION public.manager_broker_birthdays_today()
RETURNS TABLE (
  broker_id uuid,
  broker_name text,
  photo_url text,
  birth_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente Arthur Barcellos pode consultar aniversários da equipe.';
  END IF;

  RETURN QUERY
  SELECT
    b.id,
    b.name,
    b.photo_url,
    d.birth_date
  FROM public.broker_private_details d
  JOIN public.brokers b ON b.id = d.broker_id
  WHERE b.active = true
    AND d.birth_date IS NOT NULL
    AND extract(month from d.birth_date) = extract(month from today_sp)
    AND extract(day from d.birth_date) = extract(day from today_sp)
  ORDER BY b.name;
END;
$$;

DO $g$ BEGIN IF to_regprocedure('public.manager_broker_birthdays_today()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.manager_broker_birthdays_today() FROM PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.manager_broker_birthdays_today()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.manager_broker_birthdays_today() TO authenticated, service_role'; END IF; END $g$;

SELECT 'CADASTRO PRIVADO DE CORRETORES E ANIVERSARIOS INSTALADOS COM SUCESSO' AS resultado;
