CREATE OR REPLACE FUNCTION public.esign_verify(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE d public.esign_documents; chain_ok boolean := true; prev text := ''; e record; expected text; total integer := 0;
BEGIN
  SELECT * INTO d FROM public.esign_documents WHERE verification_code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND THEN RETURN NULL; END IF;
  FOR e IN SELECT * FROM public.esign_events WHERE document_id = d.id ORDER BY id LOOP
    total := total + 1;
    expected := public.esign_sha256(prev || '|' || e.document_id::text || '|' || coalesce(e.signer_id::text, '') || '|' || e.event || '|' ||
      to_char(e.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(e.meta::text, '') || '|' || coalesce(e.ip, ''));
    IF e.prev_hash <> prev OR e.hash <> expected THEN chain_ok := false; END IF;
    prev := e.hash;
  END LOOP;
  RETURN jsonb_build_object(
    'title', d.title, 'status', d.status, 'created_at', d.created_at, 'completed_at', d.completed_at, 'verification_code', d.verification_code,
    'original_sha256', d.original_sha256, 'final_sha256', d.final_sha256, 'chain_ok', chain_ok, 'events', total, 'last_hash', prev,
    'page_count', d.page_count, 'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'role', s.role, 'kind', s.kind, 'cpf_masked', public.esign_mask_cpf(s.cpf), 'status', s.status,
      'signed_at', s.signed_at, 'proof', s.signer_hash, 'selfie', s.selfie_jpg IS NOT NULL, 'document_photo', s.doc_front IS NOT NULL, 'geo', s.geo IS NOT NULL)
      ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = d.id), '[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.esign_verify_hash(_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE h text := lower(btrim(coalesce(_sha256, ''))); d public.esign_documents; which text;
BEGIN
  IF h !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT * INTO d FROM public.esign_documents WHERE final_sha256 = h ORDER BY created_at LIMIT 1;
  IF FOUND THEN which := 'final'; ELSE
    SELECT * INTO d FROM public.esign_documents WHERE original_sha256 = h ORDER BY created_at LIMIT 1;
    IF FOUND THEN which := 'original'; END IF;
  END IF;
  IF which IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'match', which, 'verification_code', d.verification_code, 'title', d.title, 'status', d.status, 'completed_at', d.completed_at,
    'signature_level', CASE WHEN d.status = 'completed' THEN public.esign_signature_level(d.id) ELSE NULL END,
    'signers_signed', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.status = 'signed'),
    'signers_total', (SELECT count(*) FROM public.esign_signers s WHERE s.document_id = d.id AND s.kind <> 'cc'));
END;
$function$;

REVOKE ALL ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.esign_verify(text), public.esign_verify_hash(text) TO anon, authenticated;
