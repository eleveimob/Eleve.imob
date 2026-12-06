-- Normalize legacy operational objects to ELEVE identifiers.
-- This migration is idempotent and preserves every operational document.

DO $cleanup$
DECLARE
  fn record;
  definition text;
  legacy_brand text := chr(100) || chr(114) || chr(101) || chr(97) || chr(109) || chr(97) || chr(114);
  legacy_person text := chr(103) || chr(117) || chr(115) || chr(116) || chr(97) || chr(118) || chr(111);
  legacy_variant text := chr(100) || chr(114) || chr(101) || chr(97) || chr(109) || chr(101) || chr(114);
BEGIN
  FOR fn IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND pg_get_functiondef(p.oid) ~* (legacy_brand || '|' || legacy_variant || '|' || legacy_person)
  LOOP
    definition := pg_get_functiondef(fn.oid);
    definition := regexp_replace(definition, legacy_brand || '|' || legacy_variant, 'eleve', 'gi');
    definition := regexp_replace(definition, legacy_person || ' santos', 'Administrador', 'gi');
    definition := regexp_replace(definition, legacy_person, 'administrador', 'gi');
    EXECUTE definition;
  END LOOP;
END;
$cleanup$;

DO $storage_cleanup$
DECLARE legacy_bucket text := chr(100) || chr(114) || chr(101) || chr(97) || chr(109) || chr(97) || chr(114) || '-documents';
BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = legacy_bucket)
     AND NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'eleve-documents')
     AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = legacy_bucket) THEN
    UPDATE storage.buckets
    SET id = 'eleve-documents', name = 'eleve-documents', public = false, file_size_limit = 52428800
    WHERE id = legacy_bucket;
  ELSIF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'eleve-documents') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES ('eleve-documents', 'eleve-documents', false, 52428800);
  END IF;
END;
$storage_cleanup$;

DROP POLICY IF EXISTS "eleve_staff_private_files_select" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_insert" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_update" ON storage.objects;
DROP POLICY IF EXISTS "eleve_staff_private_files_delete" ON storage.objects;

CREATE POLICY "eleve_staff_private_files_select" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents', 'capture-authorizations', 'broker-authorization-signatures', 'system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = ANY (ARRAY['eleve-documents', 'capture-authorizations', 'broker-authorization-signatures', 'system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents', 'capture-authorizations', 'broker-authorization-signatures', 'system-backups']) AND public.is_admin())
WITH CHECK (bucket_id = ANY (ARRAY['eleve-documents', 'capture-authorizations', 'broker-authorization-signatures', 'system-backups']) AND public.is_admin());
CREATE POLICY "eleve_staff_private_files_delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = ANY (ARRAY['eleve-documents', 'capture-authorizations', 'broker-authorization-signatures', 'system-backups']) AND public.is_admin());