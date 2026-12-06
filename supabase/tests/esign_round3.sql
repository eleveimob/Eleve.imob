-- Revisão final: imagens de selfie/documento validadas por bytes iniciais antes do hash e da trilha, IP só da borda,
-- invalidação do PDF final pelo gestor e teto da prorrogação. Transação que termina em erro de propósito: NADA fica gravado.
-- Dados fictícios. A saída é a mensagem do erro final (uma linha PASSOU/FALHOU por verificação).
DO $test$
DECLARE
  admin_id uuid := (SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'admin' WHERE p.approved IS TRUE LIMIT 1);
  other_id uuid := (SELECT p.id FROM public.profiles p WHERE p.approved IS TRUE AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role IN ('admin', 'manager')) LIMIT 1);
  report text := '';
  raw bytea; b64 text; sha text; doc jsonb; r jsonb; did uuid; n integer; txt text; i integer;
  cpf text := '529.982.247-25';
  good_jpg text := 'data:image/jpeg;base64,' || encode('\xffd8ffe0'::bytea || decode(repeat('11', 400), 'hex'), 'base64');
  good_png text := 'data:image/png;base64,' || encode('\x89504e470d0a1a0a'::bytea || decode(repeat('22', 400), 'hex'), 'base64');
  fake_jpg text := 'data:image/jpeg;base64,' || repeat('A', 600);
  png_as_jpg text := 'data:image/jpeg;base64,' || encode('\x89504e470d0a1a0a'::bytea || decode(repeat('22', 400), 'hex'), 'base64');
  bad_b64 text := 'data:image/jpeg;base64,' || repeat('!', 600);
  sig text := good_png;
  consent text := 'Declaro que li e aceito assinar eletronicamente (teste).';
  case_name text; payload jsonb;
  sigs jsonb := jsonb_build_array(jsonb_build_object('name', 'Pessoa Ficticia', 'cpf', '529.982.247-25', 'role', 'parte', 'kind', 'signer', 'require_selfie', false));
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  -- 11) IP: só cf-connecting-ip vale; X-Forwarded-For (o cliente escreve o primeiro valor) e X-Real-IP não
  PERFORM set_config('request.headers', '{"x-forwarded-for":"6.6.6.6, 198.51.100.20","x-real-ip":"7.7.7.7"}', true);
  report := report || CASE WHEN public.esign_client_ip() IS NULL THEN 'PASSOU' ELSE 'FALHOU' END || ' sem cf-connecting-ip não há IP (X-Forwarded-For ignorado)' || E'\n';
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.20","x-forwarded-for":"6.6.6.6"}', true);
  report := report || CASE WHEN public.esign_client_ip() = '198.51.100.20' THEN 'PASSOU' ELSE 'FALHOU' END || ' IP vem de cf-connecting-ip' || E'\n';

  -- 9) imagens inválidas são recusadas antes do hash e do evento
  FOREACH case_name IN ARRAY ARRAY['lixo base64 com 600 A', 'PNG declarado como JPEG', 'base64 inválido'] LOOP
    raw := convert_to('%PDF-1.4 ficticio ' || gen_random_uuid()::text || repeat(' x', 60), 'utf8'); b64 := encode(raw, 'base64'); sha := encode(extensions.digest(raw, 'sha256'), 'hex');
    doc := public.esign_create_document('Fict ' || case_name, 'outro', NULL, false, false, NULL, b64, sha, 1, sigs, '[]'::jsonb); did := (doc->>'document_id')::uuid;
    payload := jsonb_build_object('signature_png', sig, 'consent_text', consent, 'selfie_jpg', CASE case_name WHEN 'lixo base64 com 600 A' THEN fake_jpg WHEN 'PNG declarado como JPEG' THEN png_as_jpg ELSE bad_b64 END);
    BEGIN
      r := public.esign_sign(doc->'signers'->0->>'token', cpf, doc->'signers'->0->>'access_code', payload);
      report := report || 'FALHOU aceitou selfie inválida: ' || case_name || E'\n';
    EXCEPTION WHEN OTHERS THEN
      SELECT count(*) INTO n FROM public.esign_events WHERE document_id = did AND event = 'signed';
      report := report || CASE WHEN SQLERRM LIKE '%não é uma imagem válida%' AND n = 0 THEN 'PASSOU' ELSE 'FALHOU' END || ' selfie recusada, nenhum evento "signed": ' || case_name || E'\n';
    END;
  END LOOP;

  -- documento (frente) inválido também é recusado
  BEGIN
    r := public.esign_sign(doc->'signers'->0->>'token', cpf, doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', sig, 'consent_text', consent, 'doc_front', fake_jpg));
    report := report || 'FALHOU aceitou documento inválido' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || CASE WHEN SQLERRM LIKE '%frente%' THEN 'PASSOU' ELSE 'FALHOU' END || ' foto do documento inválida recusada' || E'\n'; END;

  -- selfie válida: trilha, linha e nível coerentes
  doc := public.esign_create_document('Fict selfie boa', 'outro', NULL, false, false, NULL, b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); did := (doc->>'document_id')::uuid;
  r := public.esign_sign(doc->'signers'->0->>'token', cpf, doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', sig, 'consent_text', consent, 'selfie_jpg', good_jpg));
  SELECT count(*) INTO n FROM public.esign_events WHERE document_id = did AND event = 'signed' AND (meta->>'selfie')::boolean IS TRUE;
  report := report || CASE WHEN (r->>'ok')::boolean AND n = 1 AND public.esign_signature_level(did) = 'advanced' AND (SELECT selfie_jpg IS NOT NULL FROM public.esign_signers WHERE document_id = did) THEN 'PASSOU' ELSE 'FALHOU' END || ' selfie JPEG válida: evento, linha e nível "avançada" coerentes' || E'\n';
  r := public.esign_verify(doc->>'verification_code');
  report := report || CASE WHEN r->>'signature_level' = 'advanced' AND (r->'signers'->0->>'selfie')::boolean IS TRUE THEN 'PASSOU' ELSE 'FALHOU' END || ' verificação pública mostra avançada com selfie' || E'\n';

  -- selfie vazia = ausente: nível simples e trilha sem selfie
  doc := public.esign_create_document('Fict sem selfie', 'outro', NULL, false, false, NULL, b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); did := (doc->>'document_id')::uuid;
  r := public.esign_sign(doc->'signers'->0->>'token', cpf, doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', sig, 'consent_text', consent, 'selfie_jpg', ''));
  SELECT count(*) INTO n FROM public.esign_events WHERE document_id = did AND event = 'signed' AND (meta->>'selfie')::boolean IS FALSE;
  report := report || CASE WHEN n = 1 AND public.esign_signature_level(did) = 'simple' THEN 'PASSOU' ELSE 'FALHOU' END || ' selfie vazia vale como ausente: evento e nível "simples"' || E'\n';

  -- 10) invalidar o PDF final: só gestor, com motivo, com trilha; depois gera de novo uma única vez
  raw := convert_to('%PDF-1.4 final ' || gen_random_uuid()::text || repeat(' x', 60), 'utf8');
  PERFORM public.esign_store_final(did, encode(raw, 'base64'), encode(extensions.digest(raw, 'sha256'), 'hex'));
  PERFORM set_config('request.jwt.claim.sub', other_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.esign_invalidate_final(did, 'tentativa sem ser gestor');
    report := report || 'FALHOU não-gestor invalidou o PDF final' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || CASE WHEN SQLERRM LIKE '%gestor%' THEN 'PASSOU' ELSE 'FALHOU' END || ' não-gestor não invalida o PDF final' || E'\n'; END;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.esign_invalidate_final(did, 'curto');
    report := report || 'FALHOU aceitou motivo curto' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU motivo curto é recusado' || E'\n'; END;
  PERFORM public.esign_invalidate_final(did, 'PDF gerado com defeito de renderização');
  SELECT count(*) INTO n FROM public.esign_files WHERE document_id = did AND kind = 'final';
  report := report || CASE WHEN n = 0 AND (SELECT final_sha256 IS NULL FROM public.esign_documents WHERE id = did) THEN 'PASSOU' ELSE 'FALHOU' END || ' gestor invalidou: arquivo e hash saíram' || E'\n';
  SELECT count(*) INTO n FROM public.esign_events WHERE document_id = did AND event = 'final_invalidated' AND meta->>'reason' LIKE 'PDF gerado%' AND meta->>'by' = admin_id::text;
  report := report || CASE WHEN n = 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' trilha registra quem, quando, por quê e o hash anterior' || E'\n';
  raw := convert_to('%PDF-1.4 final novo ' || gen_random_uuid()::text || repeat(' x', 60), 'utf8');
  PERFORM public.esign_store_final(did, encode(raw, 'base64'), encode(extensions.digest(raw, 'sha256'), 'hex'));
  BEGIN
    PERFORM public.esign_store_final(did, encode(raw, 'base64'), encode(extensions.digest(raw, 'sha256'), 'hex'));
    report := report || 'FALHOU substituiu de novo o PDF final' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU novo PDF final volta a travar' || E'\n'; END;
  BEGIN
    DELETE FROM public.esign_files WHERE document_id = did AND kind = 'final';
    report := report || 'FALHOU apagou o final sem a função' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU fora da função o PDF final segue travado' || E'\n'; END;

  -- prorrogação com teto
  doc := public.esign_create_document('Fict prazo', 'outro', NULL, false, false, now() + interval '1 day', b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); did := (doc->>'document_id')::uuid;
  BEGIN
    PERFORM public.esign_extend_deadline(did, now() + interval '400 days');
    report := report || 'FALHOU prorrogou além de 365 dias' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU teto de 365 dias na prorrogação' || E'\n'; END;
  PERFORM public.esign_extend_deadline(did, now() + interval '300 days');
  report := report || CASE WHEN (SELECT expires_at FROM public.esign_documents WHERE id = did) > now() + interval '299 days' THEN 'PASSOU' ELSE 'FALHOU' END || ' prorrogação de 300 dias aceita' || E'\n';

  RAISE EXCEPTION E'RESULTADO\n%', report;
END
$test$;
