CREATE OR REPLACE FUNCTION public.broker_signature_upload_allowed(_object_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.broker_signature_links l
    WHERE l.status = 'pending'
      AND l.expires_at > now()
      AND _object_name = (l.broker_id::text || '/authorization-signature.png')
  );
$$;

DO $g$ BEGIN IF to_regprocedure('public.broker_signature_upload_allowed(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.broker_signature_upload_allowed(text) TO anon, authenticated, service_role'; END IF; END $g$;

DROP POLICY IF EXISTS "broker authorization signatures anon pending insert" ON storage.objects;
DROP POLICY IF EXISTS "broker authorization signatures anon pending update" ON storage.objects;
DROP POLICY IF EXISTS "broker authorization signatures anon pending select" ON storage.objects;

CREATE POLICY "broker authorization signatures anon pending insert"
ON storage.objects FOR INSERT TO anon
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND public.broker_signature_upload_allowed(name));

CREATE POLICY "broker authorization signatures anon pending update"
ON storage.objects FOR UPDATE TO anon
USING (bucket_id = 'broker-authorization-signatures' AND public.broker_signature_upload_allowed(name))
WITH CHECK (bucket_id = 'broker-authorization-signatures' AND public.broker_signature_upload_allowed(name));

CREATE POLICY "broker authorization signatures anon pending select"
ON storage.objects FOR SELECT TO anon
USING (bucket_id = 'broker-authorization-signatures' AND public.broker_signature_upload_allowed(name));