CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
DO $secret$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name='eleve_backup_cron_secret') THEN
   PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'eleve_backup_cron_secret','Token aleatorio para disparo de backup via pg_cron');
 END IF;
END $secret$;
CREATE OR REPLACE FUNCTION public.eleve_verify_backup_cron_token(_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT coalesce(
  length(_token)=64 AND EXISTS(
    SELECT 1 FROM vault.decrypted_secrets d
    WHERE d.name='eleve_backup_cron_secret'
    AND d.decrypted_secret = _token
  ),false)
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_backup_cron_token(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_verify_backup_cron_token(text) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_backup_cron_token(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_verify_backup_cron_token(text) TO service_role'; END IF; END $g$;
