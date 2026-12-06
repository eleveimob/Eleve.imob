-- O gerente abre a autorização anexada às captações da própria equipe (é o que ele confere antes de aprovar).
CREATE OR REPLACE FUNCTION public.team_can_read_capture_authorization(_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.property_captures c
     WHERE c.authorization_file_path = _path
       AND (public.can_decide_capture(c.broker_id, c.fifty_broker_id)
            OR (public.eleve_is_team_manager('captures') AND (c.broker_id = ANY (public.eleve_team_broker_ids())
                OR c.fifty_broker_id = ANY (public.eleve_team_broker_ids()) OR c.co_broker_ids && public.eleve_team_broker_ids()))))
$$;
DO $g$ BEGIN IF to_regprocedure('public.team_can_read_capture_authorization(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.team_can_read_capture_authorization(text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.team_can_read_capture_authorization(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.team_can_read_capture_authorization(text) TO authenticated'; END IF; END $g$;
DROP POLICY IF EXISTS capture_authorization_team_read ON storage.objects;
CREATE POLICY capture_authorization_team_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'capture-authorizations' AND public.team_can_read_capture_authorization(name));
