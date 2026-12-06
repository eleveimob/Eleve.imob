-- Trilha de auditoria das leituras do Smart Scan: quem leu, que tipo, hash do conteúdo (sem guardar o documento), confiança e avisos.
-- Serve para avisar leitura repetida do mesmo documento e para o gestor auditar. Aditiva e idempotente.
CREATE TABLE IF NOT EXISTS public.smart_scan_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('sale', 'proposal', 'rental', 'broker')),
  content_hash text NOT NULL CHECK (char_length(content_hash) BETWEEN 16 AND 128),
  confidence integer CHECK (confidence BETWEEN 0 AND 100),
  reviewed boolean NOT NULL DEFAULT false,
  filled_fields integer NOT NULL DEFAULT 0 CHECK (filled_fields >= 0),
  notes_count integer NOT NULL DEFAULT 0 CHECK (notes_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS smart_scan_audit_user_hash_idx ON public.smart_scan_audit (user_id, content_hash, created_at DESC);
ALTER TABLE public.smart_scan_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_scan_audit_insert_own ON public.smart_scan_audit;
CREATE POLICY smart_scan_audit_insert_own ON public.smart_scan_audit FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.eleve_role() IS NOT NULL);
DROP POLICY IF EXISTS smart_scan_audit_select_own_or_gestor ON public.smart_scan_audit;
CREATE POLICY smart_scan_audit_select_own_or_gestor ON public.smart_scan_audit FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.eleve_is_gestor());
REVOKE ALL ON public.smart_scan_audit FROM anon, PUBLIC;
GRANT SELECT, INSERT ON public.smart_scan_audit TO authenticated;
NOTIFY pgrst, 'reload schema';
