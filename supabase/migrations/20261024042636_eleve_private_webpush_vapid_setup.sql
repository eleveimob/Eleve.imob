DO $setup$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM vault.secrets WHERE name='eleve_notifications_cron_secret') THEN
   PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'eleve_notifications_cron_secret','Token de chamadas programadas Web Push ELEVE');
 END IF;
END $setup$;

CREATE OR REPLACE FUNCTION public.eleve_verify_notifications_cron_token(_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT coalesce(length(_token)=64 AND EXISTS(
  SELECT 1 FROM vault.decrypted_secrets
   WHERE name='eleve_notifications_cron_secret' AND decrypted_secret=_token
 ),false);
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_notifications_cron_token(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_verify_notifications_cron_token(text) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_notifications_cron_token(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_verify_notifications_cron_token(text) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.eleve_webpush_init_keys(_public_key text,_private_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE existing_public bool; existing_private bool;
BEGIN
 IF _public_key !~ '^[A-Za-z0-9_-]{87}$' OR _private_key !~ '^[A-Za-z0-9_-]{43}$' THEN
   RAISE EXCEPTION 'Formato VAPID invalido';
 END IF;
 PERFORM pg_advisory_xact_lock(88412001);
 SELECT EXISTS(SELECT 1 FROM vault.secrets WHERE name='eleve_webpush_vapid_public') INTO existing_public;
 SELECT EXISTS(SELECT 1 FROM vault.secrets WHERE name='eleve_webpush_vapid_private') INTO existing_private;
 IF existing_public AND existing_private THEN RETURN true; END IF;
 IF existing_public <> existing_private THEN RAISE EXCEPTION 'VAPID incompleto; revisão manual'; END IF;
 PERFORM vault.create_secret(_public_key,'eleve_webpush_vapid_public','Chave publica de Web Push da ELEVE');
 PERFORM vault.create_secret(_private_key,'eleve_webpush_vapid_private','Chave privada VAPID Web Push; somente servidor');
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.eleve_webpush_keys()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT jsonb_build_object(
  'publicKey',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='eleve_webpush_vapid_public'),
  'privateKey',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='eleve_webpush_vapid_private')
 );
$$;

CREATE OR REPLACE FUNCTION public.eleve_webpush_public_key()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT decrypted_secret FROM vault.decrypted_secrets
 WHERE name='eleve_webpush_vapid_public' LIMIT 1;
$$;

DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_init_keys(text,text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_webpush_init_keys(text,text) FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_keys()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_webpush_keys() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_public_key()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_webpush_public_key() FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_init_keys(text,text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_webpush_init_keys(text,text) TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_keys()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_webpush_keys() TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_webpush_public_key()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_webpush_public_key() TO authenticated, service_role'; END IF; END $g$;
