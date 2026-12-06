-- Emissão assistida de certidões (Fase 1): dossiê por transação, pessoas, certidões e PDFs.
-- O sistema não emite nem quebra CAPTCHA: o corretor emite no portal oficial e envia o PDF; aqui ficam a ficha,
-- o status, a validade, a renomeação e o dossiê em ZIP.
-- Acesso: o gestor vê e edita tudo; o corretor vê e edita os dossiês dos quais é o responsável.

CREATE TABLE IF NOT EXISTS public.certificate_dossiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  property_code text,
  registry_number text,
  registry_office text,
  municipal_registration text,
  property_address text,
  sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL,
  proposal_id uuid REFERENCES public.purchase_proposals(id) ON DELETE SET NULL,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS certificate_dossiers_broker_idx ON public.certificate_dossiers (broker_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.certificate_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.certificate_dossiers(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'seller' CHECK (role IN ('seller','buyer')),
  kind text NOT NULL DEFAULT 'pf' CHECK (kind IN ('pf','pj')),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  document text,
  birth_date date,
  mother_name text,
  father_name text,
  email text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS certificate_parties_dossier_idx ON public.certificate_parties (dossier_id, position);

-- Uma linha por certidão: do imóvel (party_id nulo) ou de uma pessoa.
CREATE TABLE IF NOT EXISTS public.certificate_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.certificate_dossiers(id) ON DELETE CASCADE,
  party_id uuid REFERENCES public.certificate_parties(id) ON DELETE CASCADE,
  cert_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','requested','received')),
  requested_at timestamptz,
  issued_at date,
  valid_until date,
  file_path text,
  file_name text,
  file_size bigint,
  notes text,
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS certificate_items_unique_idx
  ON public.certificate_items (dossier_id, coalesce(party_id, '00000000-0000-0000-0000-000000000000'::uuid), cert_key);

DROP TRIGGER IF EXISTS certificate_dossiers_touch ON public.certificate_dossiers;
CREATE TRIGGER certificate_dossiers_touch BEFORE UPDATE ON public.certificate_dossiers FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS certificate_parties_touch ON public.certificate_parties;
CREATE TRIGGER certificate_parties_touch BEFORE UPDATE ON public.certificate_parties FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS certificate_items_touch ON public.certificate_items;
CREATE TRIGGER certificate_items_touch BEFORE UPDATE ON public.certificate_items FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Quem pode ver/editar um dossiê.
CREATE OR REPLACE FUNCTION public.can_access_certificate_dossier(_dossier_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.certificate_dossiers d
    WHERE d.id = _dossier_id
      AND (
        public.is_admin()
        OR public.eleve_staff_can('sales', true)
        OR (public.has_page_access('sales', false) AND d.broker_id IS NOT NULL AND d.broker_id = public.current_broker_id())
      )
  );
$$;
DO $g$ BEGIN IF to_regprocedure('public.can_access_certificate_dossier(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.can_access_certificate_dossier(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.can_access_certificate_dossier(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.can_access_certificate_dossier(uuid) TO authenticated, service_role'; END IF; END $g$;

ALTER TABLE public.certificate_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_dossiers, public.certificate_parties, public.certificate_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.certificate_dossiers, public.certificate_parties, public.certificate_items TO authenticated;
GRANT ALL ON public.certificate_dossiers, public.certificate_parties, public.certificate_items TO service_role;

DROP POLICY IF EXISTS certificate_dossiers_read ON public.certificate_dossiers;
CREATE POLICY certificate_dossiers_read ON public.certificate_dossiers FOR SELECT TO authenticated
  USING (public.can_access_certificate_dossier(id));
DROP POLICY IF EXISTS certificate_dossiers_insert ON public.certificate_dossiers;
CREATE POLICY certificate_dossiers_insert ON public.certificate_dossiers FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin() OR public.eleve_staff_can('sales', true)
    OR (public.has_page_access('sales', false) AND broker_id IS NOT NULL AND broker_id = public.current_broker_id())
  );
DROP POLICY IF EXISTS certificate_dossiers_update ON public.certificate_dossiers;
CREATE POLICY certificate_dossiers_update ON public.certificate_dossiers FOR UPDATE TO authenticated
  USING (public.can_access_certificate_dossier(id))
  WITH CHECK (
    public.is_admin() OR public.eleve_staff_can('sales', true)
    OR (broker_id IS NOT NULL AND broker_id = public.current_broker_id())
  );
DROP POLICY IF EXISTS certificate_dossiers_delete ON public.certificate_dossiers;
CREATE POLICY certificate_dossiers_delete ON public.certificate_dossiers FOR DELETE TO authenticated
  USING (public.can_access_certificate_dossier(id));

DROP POLICY IF EXISTS certificate_parties_all ON public.certificate_parties;
CREATE POLICY certificate_parties_all ON public.certificate_parties FOR ALL TO authenticated
  USING (public.can_access_certificate_dossier(dossier_id))
  WITH CHECK (public.can_access_certificate_dossier(dossier_id));

DROP POLICY IF EXISTS certificate_items_all ON public.certificate_items;
CREATE POLICY certificate_items_all ON public.certificate_items FOR ALL TO authenticated
  USING (public.can_access_certificate_dossier(dossier_id))
  WITH CHECK (public.can_access_certificate_dossier(dossier_id));

-- PDFs em bucket privado; o caminho começa pelo id do dossiê.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('certificate-files', 'certificate-files', false, 20971520, ARRAY['application/pdf','image/jpeg','image/png']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS certificate_files_read ON storage.objects;
CREATE POLICY certificate_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'certificate-files' AND public.can_access_certificate_dossier(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS certificate_files_insert ON storage.objects;
CREATE POLICY certificate_files_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'certificate-files' AND public.can_access_certificate_dossier(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS certificate_files_update ON storage.objects;
CREATE POLICY certificate_files_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'certificate-files' AND public.can_access_certificate_dossier(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS certificate_files_delete ON storage.objects;
CREATE POLICY certificate_files_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'certificate-files' AND public.can_access_certificate_dossier(((storage.foldername(name))[1])::uuid));
