-- Captação Ativa: próxima ação/lembrete, anotações com data, certidão de matrícula (solicitação + anexo) e exclusão.
-- Tudo por usuário: cada corretor só enxerga e altera o que é dele, e só com acesso à página Captações.

ALTER TABLE public.active_capture_prospects
  ADD COLUMN IF NOT EXISTS next_action_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_action_note text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS active_capture_prospects_next_action_idx
  ON public.active_capture_prospects (created_by, next_action_at)
  WHERE next_action_at IS NOT NULL;

DROP POLICY IF EXISTS active_capture_prospects_delete_own ON public.active_capture_prospects;
CREATE POLICY active_capture_prospects_delete_own ON public.active_capture_prospects
  FOR DELETE TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));

-- Anotações com data (histórico da ficha).
CREATE TABLE IF NOT EXISTS public.active_capture_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id uuid NOT NULL REFERENCES public.active_capture_prospects(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS active_capture_notes_prospect_idx ON public.active_capture_notes (prospect_id, created_at DESC);

-- Certidão de matrícula (Cartório de Registro de Imóveis): "solicitei" -> "recebi", com o PDF anexado.
CREATE TABLE IF NOT EXISTS public.active_capture_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id uuid NOT NULL UNIQUE REFERENCES public.active_capture_prospects(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'solicitada' CHECK (status IN ('solicitada', 'recebida', 'dispensada')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz,
  protocol text NOT NULL DEFAULT '',
  file_path text,
  file_name text,
  mime_type text,
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS active_capture_certificates_touch ON public.active_capture_certificates;
CREATE TRIGGER active_capture_certificates_touch BEFORE UPDATE ON public.active_capture_certificates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.active_capture_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.active_capture_certificates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.active_capture_notes, public.active_capture_certificates FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.active_capture_notes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.active_capture_certificates TO authenticated;

-- A ficha-mãe precisa ser do mesmo usuário (impede anotar ou anexar na ficha de outro corretor).
DROP POLICY IF EXISTS active_capture_notes_select_own ON public.active_capture_notes;
CREATE POLICY active_capture_notes_select_own ON public.active_capture_notes FOR SELECT TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_notes_insert_own ON public.active_capture_notes;
CREATE POLICY active_capture_notes_insert_own ON public.active_capture_notes FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid() AND public.has_page_access('captures', false)
    AND EXISTS (SELECT 1 FROM public.active_capture_prospects p WHERE p.id = prospect_id AND p.created_by = auth.uid())
  );
DROP POLICY IF EXISTS active_capture_notes_delete_own ON public.active_capture_notes;
CREATE POLICY active_capture_notes_delete_own ON public.active_capture_notes FOR DELETE TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));

DROP POLICY IF EXISTS active_capture_certificates_select_own ON public.active_capture_certificates;
CREATE POLICY active_capture_certificates_select_own ON public.active_capture_certificates FOR SELECT TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_certificates_insert_own ON public.active_capture_certificates;
CREATE POLICY active_capture_certificates_insert_own ON public.active_capture_certificates FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid() AND public.has_page_access('captures', false)
    AND EXISTS (SELECT 1 FROM public.active_capture_prospects p WHERE p.id = prospect_id AND p.created_by = auth.uid())
  );
DROP POLICY IF EXISTS active_capture_certificates_update_own ON public.active_capture_certificates;
CREATE POLICY active_capture_certificates_update_own ON public.active_capture_certificates FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false))
  WITH CHECK (created_by = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_certificates_delete_own ON public.active_capture_certificates;
CREATE POLICY active_capture_certificates_delete_own ON public.active_capture_certificates FOR DELETE TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));

-- Bucket privado dos PDFs das certidões; o caminho começa pelo id do usuário: <user_id>/<ficha>/<arquivo>.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('active-capture-files', 'active-capture-files', false, 20971520, ARRAY['application/pdf','image/jpeg','image/png','image/webp']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS active_capture_files_read ON storage.objects;
CREATE POLICY active_capture_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'active-capture-files' AND (storage.foldername(name))[1] = auth.uid()::text AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_files_insert ON storage.objects;
CREATE POLICY active_capture_files_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'active-capture-files' AND (storage.foldername(name))[1] = auth.uid()::text AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_files_delete ON storage.objects;
CREATE POLICY active_capture_files_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'active-capture-files' AND (storage.foldername(name))[1] = auth.uid()::text AND public.has_page_access('captures', false));
