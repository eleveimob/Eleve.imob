-- Conexão do Google Drive pelo botão do sistema: a autorização fica no Vault; só a chave de serviço lê ou grava.
CREATE TABLE IF NOT EXISTS public.system_drive_oauth_states (
  state_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.system_drive_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.system_drive_oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.system_drive_oauth_states TO service_role;

CREATE OR REPLACE FUNCTION public.eleve_set_drive_connection(_refresh_token text, _folder_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item record;
  existing uuid;
BEGIN
  FOR item IN SELECT * FROM (VALUES ('eleve_drive_refresh_token', _refresh_token), ('eleve_drive_folder_id', _folder_id)) AS v(name, value) LOOP
    SELECT id INTO existing FROM vault.secrets WHERE name = item.name;
    IF existing IS NULL THEN
      PERFORM vault.create_secret(item.value, item.name);
    ELSE
      PERFORM vault.update_secret(existing, item.value);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.eleve_get_drive_connection()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'refresh_token', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_drive_refresh_token'),
    'folder_id', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_drive_folder_id'));
$$;

DO $g$ BEGIN IF to_regprocedure('public.eleve_set_drive_connection(text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_set_drive_connection(text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_get_drive_connection()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.eleve_get_drive_connection() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_set_drive_connection(text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_set_drive_connection(text, text) TO service_role'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_get_drive_connection()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.eleve_get_drive_connection() TO service_role'; END IF; END $g$;
