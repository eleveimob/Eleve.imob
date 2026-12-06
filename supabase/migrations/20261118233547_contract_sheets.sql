-- Ficha de elaboração de contrato (dados MUITO sensíveis: CPF, RG, dados bancários).
-- Só o dono vê e edita: nenhuma política de modo desenvolvedor, gerente, equipe ou administrativo. Aditivo e idempotente.
-- Arquivos (documentos digitalizados) ficam no bucket privado contract-sheet-files, na pasta do dono.

CREATE TABLE IF NOT EXISTS public.contract_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'finalizada')),
  control_number text NOT NULL DEFAULT '' CHECK (char_length(control_number) <= 60),
  sheet_date date,
  deal jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(deal) <= 204800),
  bank jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(bank) <= 204800),
  property jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(property) <= 204800),
  payment jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(payment) <= 204800),
  conditions text[] NOT NULL DEFAULT '{}' CHECK (cardinality(conditions) <= 10 AND char_length(array_to_string(conditions, ',')) <= 500),
  commission_payment text[] NOT NULL DEFAULT '{}' CHECK (cardinality(commission_payment) <= 10 AND char_length(array_to_string(commission_payment, ',')) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000),
  payment_text jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(payment_text) <= 204800),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contract_sheet_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sheet_id uuid NOT NULL REFERENCES public.contract_sheets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('vendedor', 'comprador')),
  position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 50),
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(data) <= 204800),
  review_flags jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(review_flags) <= 204800),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sheet_id, role, position)
);

CREATE TABLE IF NOT EXISTS public.contract_sheet_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sheet_id uuid NOT NULL REFERENCES public.contract_sheets(id) ON DELETE CASCADE,
  party_id uuid REFERENCES public.contract_sheet_parties(id) ON DELETE SET NULL,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path text NOT NULL CHECK (char_length(storage_path) BETWEEN 3 AND 500 AND storage_path LIKE user_id::text || '/%'),
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  mime_type text NOT NULL CHECK (char_length(mime_type) <= 100),
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes BETWEEN 0 AND 15728640),
  detected_kind text CHECK (detected_kind IS NULL OR char_length(detected_kind) <= 60),
  extraction jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(extraction) <= 204800),
  confidence numeric(5,4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'processado', 'erro')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contract_sheets_user_updated_idx ON public.contract_sheets (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS contract_sheet_parties_sheet_idx ON public.contract_sheet_parties (sheet_id);
CREATE INDEX IF NOT EXISTS contract_sheet_parties_user_idx ON public.contract_sheet_parties (user_id);
CREATE INDEX IF NOT EXISTS contract_sheet_files_sheet_idx ON public.contract_sheet_files (sheet_id);
CREATE INDEX IF NOT EXISTS contract_sheet_files_party_idx ON public.contract_sheet_files (party_id);
CREATE INDEX IF NOT EXISTS contract_sheet_files_user_idx ON public.contract_sheet_files (user_id);

-- RLS: só o dono. Nenhuma política para gerente, equipe, administrativo ou modo desenvolvedor.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contract_sheets', 'contract_sheet_parties', 'contract_sheet_files']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_own', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))', t || '_own', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated, anon', t);
  END LOOP;
END $$;

-- Parte e arquivo só podem apontar para ficha (e parte) do MESMO dono; a checagem de FK ignora a RLS.
CREATE OR REPLACE FUNCTION public.contract_sheet_check_same_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.contract_sheets s WHERE s.id = NEW.sheet_id AND s.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'contract_sheet_files' AND NEW.party_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contract_sheet_parties p WHERE p.id = NEW.party_id AND p.user_id = NEW.user_id AND p.sheet_id = NEW.sheet_id
  ) THEN
    RAISE EXCEPTION 'Referência inválida.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.contract_sheet_check_same_owner()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.contract_sheet_check_same_owner() FROM PUBLIC, anon, authenticated'; END IF; END $g$;

DROP TRIGGER IF EXISTS contract_sheet_same_owner ON public.contract_sheet_parties;
CREATE TRIGGER contract_sheet_same_owner BEFORE INSERT OR UPDATE ON public.contract_sheet_parties FOR EACH ROW EXECUTE FUNCTION public.contract_sheet_check_same_owner();
DROP TRIGGER IF EXISTS contract_sheet_same_owner ON public.contract_sheet_files;
CREATE TRIGGER contract_sheet_same_owner BEFORE INSERT OR UPDATE ON public.contract_sheet_files FOR EACH ROW EXECUTE FUNCTION public.contract_sheet_check_same_owner();

DROP TRIGGER IF EXISTS contract_sheets_touch ON public.contract_sheets;
CREATE TRIGGER contract_sheets_touch BEFORE UPDATE ON public.contract_sheets FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS contract_sheet_parties_touch ON public.contract_sheet_parties;
CREATE TRIGGER contract_sheet_parties_touch BEFORE UPDATE ON public.contract_sheet_parties FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Bucket privado dos documentos: pasta = id do dono. Sem UPDATE (arquivo novo = caminho novo).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('contract-sheet-files', 'contract-sheet-files', false, 15728640, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 15728640, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS contract_sheet_files_read_own ON storage.objects;
CREATE POLICY contract_sheet_files_read_own ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'contract-sheet-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS contract_sheet_files_insert_own ON storage.objects;
CREATE POLICY contract_sheet_files_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'contract-sheet-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS contract_sheet_files_delete_own ON storage.objects;
CREATE POLICY contract_sheet_files_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'contract-sheet-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
