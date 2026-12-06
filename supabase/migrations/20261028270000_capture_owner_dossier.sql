-- Ficha restrita do proprietário na captação com autorização assinada (pedido do gestor, 28/10/2026).
-- CPF e RG ficam criptografados no banco com uma chave guardada no Vault do Supabase; os documentos ficam
-- num bucket privado; todo acesso a documento é registrado. Só veem o gestor e os corretores autorizados por
-- captação. Imóvel sem autorização assinada não tem esta ficha.

-- Chave de PII no Vault (gerada uma vez; nunca sai do banco em texto).
SELECT vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'owner_pii_key', 'Chave de CPF/RG dos proprietários — ficha da captação')
WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'owner_pii_key');

-- Checklist da venda reaproveita a página Certidões: a captação aponta para um dossiê.
ALTER TABLE public.property_captures ADD COLUMN IF NOT EXISTS certificate_dossier_id uuid REFERENCES public.certificate_dossiers(id) ON DELETE SET NULL;

-- 1) Dados do proprietário digitados pelo gestor (CPF/RG criptografados).
CREATE TABLE IF NOT EXISTS public.capture_owner_private (
  capture_id uuid PRIMARY KEY REFERENCES public.property_captures(id) ON DELETE CASCADE,
  full_name text,
  marital_status text,
  phone text,
  cpf_enc bytea,
  rg_enc bytea,
  cpf_last3 text,                 -- só os 3 últimos dígitos, para conferência sem decifrar
  consent_type text,
  consent_date date,
  created_by uuid DEFAULT auth.uid(),
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2) Documentos (RG, CPF, casamento, matrícula, autorização) — metadados; o arquivo fica no bucket privado.
CREATE TABLE IF NOT EXISTS public.capture_owner_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id uuid NOT NULL REFERENCES public.property_captures(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('rg','cpf','marriage_certificate','matricula','authorization','other')),
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  uploaded_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS capture_owner_files_capture_idx ON public.capture_owner_files (capture_id, created_at DESC);

-- 3) Corretores autorizados a ver a ficha restrita de uma captação (além do gestor e do dono da captação).
CREATE TABLE IF NOT EXISTS public.capture_owner_access (
  capture_id uuid NOT NULL REFERENCES public.property_captures(id) ON DELETE CASCADE,
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE CASCADE,
  granted_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (capture_id, broker_id)
);

-- 4) Registro de quem acessou cada documento e quando.
CREATE TABLE IF NOT EXISTS public.capture_owner_access_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id uuid NOT NULL REFERENCES public.property_captures(id) ON DELETE CASCADE,
  file_id uuid REFERENCES public.capture_owner_files(id) ON DELETE SET NULL,
  action text NOT NULL,
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS capture_owner_access_log_capture_idx ON public.capture_owner_access_log (capture_id, at DESC);

DROP TRIGGER IF EXISTS capture_owner_private_touch ON public.capture_owner_private;
CREATE TRIGGER capture_owner_private_touch BEFORE UPDATE ON public.capture_owner_private FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Quem pode ver a ficha restrita de uma captação.
CREATE OR REPLACE FUNCTION public.can_access_capture_owner(_capture_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.property_captures c
    WHERE c.id = _capture_id
      AND (
        public.is_admin()
        OR c.broker_id = public.current_broker_id()
        OR EXISTS (SELECT 1 FROM public.capture_owner_access a WHERE a.capture_id = c.id AND a.broker_id = public.current_broker_id())
      )
  );
$$;
DO $g$ BEGIN IF to_regprocedure('public.can_access_capture_owner(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_access_capture_owner(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_access_capture_owner(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_access_capture_owner(uuid) TO authenticated, service_role'; END IF; END $g$;

-- Grava a ficha do proprietário, cifrando CPF e RG com a chave do Vault.
CREATE OR REPLACE FUNCTION public.save_capture_owner_private(
  _capture_id uuid, _full_name text, _marital_status text, _phone text,
  _cpf text, _rg text, _consent_type text, _consent_date date
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE k text; cpf_digits text := nullif(regexp_replace(coalesce(_cpf,''), '\D', '', 'g'), '');
BEGIN
  IF NOT public.can_access_capture_owner(_capture_id) THEN
    RAISE EXCEPTION 'Sem permissão para editar a ficha deste imóvel.';
  END IF;
  SELECT decrypted_secret INTO k FROM vault.decrypted_secrets WHERE name = 'owner_pii_key';
  INSERT INTO public.capture_owner_private (capture_id, full_name, marital_status, phone, cpf_enc, rg_enc, cpf_last3, consent_type, consent_date, updated_by)
  VALUES (
    _capture_id, nullif(btrim(_full_name),''), nullif(btrim(_marital_status),''), nullif(btrim(_phone),''),
    CASE WHEN cpf_digits IS NULL THEN NULL ELSE extensions.pgp_sym_encrypt(cpf_digits, k) END,
    CASE WHEN nullif(btrim(_rg),'') IS NULL THEN NULL ELSE extensions.pgp_sym_encrypt(btrim(_rg), k) END,
    right(cpf_digits, 3), nullif(btrim(_consent_type),''), _consent_date, (SELECT auth.uid())
  )
  ON CONFLICT (capture_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, marital_status = EXCLUDED.marital_status, phone = EXCLUDED.phone,
    cpf_enc = EXCLUDED.cpf_enc, rg_enc = EXCLUDED.rg_enc, cpf_last3 = EXCLUDED.cpf_last3,
    consent_type = EXCLUDED.consent_type, consent_date = EXCLUDED.consent_date,
    updated_by = (SELECT auth.uid()), updated_at = now();
  INSERT INTO public.capture_owner_access_log (capture_id, action) VALUES (_capture_id, 'save_owner_private');
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.save_capture_owner_private(uuid,text,text,text,text,text,text,date)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.save_capture_owner_private(uuid,text,text,text,text,text,text,date) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_capture_owner_private(uuid,text,text,text,text,text,text,date)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.save_capture_owner_private(uuid,text,text,text,text,text,text,date) TO authenticated, service_role'; END IF; END $g$;

-- Lê a ficha já decifrada (e registra o acesso). Só para quem tem permissão.
CREATE OR REPLACE FUNCTION public.get_capture_owner_private(_capture_id uuid)
RETURNS TABLE (full_name text, marital_status text, phone text, cpf text, rg text, consent_type text, consent_date date, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE k text;
BEGIN
  IF NOT public.can_access_capture_owner(_capture_id) THEN
    RAISE EXCEPTION 'Sem permissão para ver a ficha deste imóvel.';
  END IF;
  SELECT decrypted_secret INTO k FROM vault.decrypted_secrets WHERE name = 'owner_pii_key';
  RETURN QUERY
    SELECT p.full_name, p.marital_status, p.phone,
      CASE WHEN p.cpf_enc IS NULL THEN NULL ELSE extensions.pgp_sym_decrypt(p.cpf_enc, k) END,
      CASE WHEN p.rg_enc IS NULL THEN NULL ELSE extensions.pgp_sym_decrypt(p.rg_enc, k) END,
      p.consent_type, p.consent_date, p.updated_at
    FROM public.capture_owner_private p WHERE p.capture_id = _capture_id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.get_capture_owner_private(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.get_capture_owner_private(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.get_capture_owner_private(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_capture_owner_private(uuid) TO authenticated, service_role'; END IF; END $g$;

-- Registra o acesso a um documento (chamado quando o link de download é gerado).
CREATE OR REPLACE FUNCTION public.log_capture_owner_file_access(_file_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE _capture uuid;
BEGIN
  SELECT capture_id INTO _capture FROM public.capture_owner_files WHERE id = _file_id;
  IF _capture IS NULL OR NOT public.can_access_capture_owner(_capture) THEN
    RAISE EXCEPTION 'Sem permissão para abrir este documento.';
  END IF;
  INSERT INTO public.capture_owner_access_log (capture_id, file_id, action) VALUES (_capture, _file_id, 'open_document');
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.log_capture_owner_file_access(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.log_capture_owner_file_access(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.log_capture_owner_file_access(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.log_capture_owner_file_access(uuid) TO authenticated, service_role'; END IF; END $g$;

ALTER TABLE public.capture_owner_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capture_owner_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capture_owner_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capture_owner_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.capture_owner_private, public.capture_owner_files, public.capture_owner_access, public.capture_owner_access_log FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.capture_owner_files, public.capture_owner_access TO authenticated;
GRANT SELECT ON public.capture_owner_private, public.capture_owner_access_log TO authenticated;
GRANT ALL ON public.capture_owner_private, public.capture_owner_files, public.capture_owner_access, public.capture_owner_access_log TO service_role;

-- A ficha com CPF/RG cifrados só é lida pela função (que decifra); a linha crua fica só para o gestor.
DROP POLICY IF EXISTS capture_owner_private_admin ON public.capture_owner_private;
CREATE POLICY capture_owner_private_admin ON public.capture_owner_private FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS capture_owner_files_read ON public.capture_owner_files;
CREATE POLICY capture_owner_files_read ON public.capture_owner_files FOR SELECT TO authenticated USING (public.can_access_capture_owner(capture_id));
DROP POLICY IF EXISTS capture_owner_files_write ON public.capture_owner_files;
CREATE POLICY capture_owner_files_write ON public.capture_owner_files FOR ALL TO authenticated
  USING (public.can_access_capture_owner(capture_id)) WITH CHECK (public.can_access_capture_owner(capture_id));

-- Só o gestor concede ou tira o acesso de outros corretores.
DROP POLICY IF EXISTS capture_owner_access_read ON public.capture_owner_access;
CREATE POLICY capture_owner_access_read ON public.capture_owner_access FOR SELECT TO authenticated USING (public.can_access_capture_owner(capture_id));
DROP POLICY IF EXISTS capture_owner_access_admin ON public.capture_owner_access;
CREATE POLICY capture_owner_access_admin ON public.capture_owner_access FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS capture_owner_log_read ON public.capture_owner_access_log;
CREATE POLICY capture_owner_log_read ON public.capture_owner_access_log FOR SELECT TO authenticated USING (public.can_access_capture_owner(capture_id));

-- Bucket privado dos documentos do proprietário; o caminho começa pelo id da captação.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('owner-documents', 'owner-documents', false, 20971520, ARRAY['application/pdf','image/jpeg','image/png','image/webp']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS owner_documents_read ON storage.objects;
CREATE POLICY owner_documents_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'owner-documents' AND public.can_access_capture_owner(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS owner_documents_insert ON storage.objects;
CREATE POLICY owner_documents_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'owner-documents' AND public.can_access_capture_owner(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS owner_documents_delete ON storage.objects;
CREATE POLICY owner_documents_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'owner-documents' AND public.can_access_capture_owner(((storage.foldername(name))[1])::uuid));
