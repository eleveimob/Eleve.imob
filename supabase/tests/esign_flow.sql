-- Roteiro de teste ponta a ponta da assinatura eletrônica (1, 2 e 3 signatários, ordem, travas, verificação).
-- Roda inteiro dentro de uma transação que termina em erro de propósito: NADA fica gravado.
-- Dados 100% fictícios. Execute como administrador do banco (ex.: SQL Editor).
-- A saída é a mensagem do erro final, com uma linha PASSOU/FALHOU por verificação.
DO $test$
DECLARE
  admin_id uuid := (SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1);
  report text := '';
  raw bytea; b64 text; sha text;
  cpfs text[] := ARRAY['529.982.247-25', '111.444.777-35', '390.533.447-05'];
  sig text := 'data:image/png;base64,iVBORw0KGgo=';
  jpg text := 'data:image/jpeg;base64,' || encode('\xffd8ffe0'::bytea || decode(repeat('11', 400), 'hex'), 'base64');
  consent text := 'Declaro que li o documento e aceito assinar eletronicamente (teste).';
  doc jsonb; sg jsonb; r jsonb; did uuid; i integer; n integer; ordered boolean; selfie boolean; txt text; step_name text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.headers', '{"x-forwarded-for":"203.0.113.9","user-agent":"Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/120 Mobile Safari/537.36"}', true);

  FOR n, ordered, selfie IN SELECT * FROM (VALUES (1, false, true), (2, false, true), (3, true, true), (1, false, false)) AS t(a, b, c) LOOP
    raw := convert_to('%PDF-1.4' || repeat(E'
% conteudo ficticio de teste para o assinador eletronico', 4) || E'
% ' || gen_random_uuid()::text || E'
%%EOF', 'utf8');
    b64 := encode(raw, 'base64');
    sha := encode(extensions.digest(raw, 'sha256'), 'hex');
    step_name := n || ' signatario(s), ordem=' || ordered || ', selfie=' || selfie;
    SELECT jsonb_agg(jsonb_build_object('name', 'Pessoa Ficticia ' || g, 'cpf', cpfs[g], 'role', 'parte', 'kind', 'signer', 'require_selfie', selfie, 'order', g))
      INTO sg FROM generate_series(1, n) g;
    doc := public.esign_create_document('Contrato ficticio ' || step_name, 'outro', NULL, ordered, false, NULL, b64, sha, 1, sg, '[]'::jsonb);
    did := (doc->>'document_id')::uuid;

    r := public.esign_unlock(doc->'signers'->0->>'token', cpfs[1], '000000');
    report := report || CASE WHEN (r->>'ok')::boolean IS FALSE THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] código errado é recusado' || E'\n';

    IF ordered THEN
      BEGIN
        r := public.esign_sign(doc->'signers'->1->>'token', cpfs[2], doc->'signers'->1->>'access_code',
          jsonb_build_object('signature_png', sig, 'selfie_jpg', jpg, 'consent_text', consent));
        report := report || 'FALHOU [' || step_name || '] assinou fora de ordem' || E'\n';
      EXCEPTION WHEN OTHERS THEN
        report := report || CASE WHEN SQLERRM LIKE '%vez%' THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] fora de ordem bloqueado: ' || SQLERRM || E'\n';
      END;
    END IF;

    FOR i IN 1..n LOOP
      r := public.esign_unlock(doc->'signers'->(i-1)->>'token', cpfs[i], doc->'signers'->(i-1)->>'access_code');
      IF NOT (r->>'ok')::boolean OR r->>'file' IS NULL THEN report := report || 'FALHOU [' || step_name || '] abrir documento ' || i || E'\n'; END IF;
      r := public.esign_sign(doc->'signers'->(i-1)->>'token', cpfs[i], doc->'signers'->(i-1)->>'access_code',
        jsonb_build_object('signature_png', sig, 'selfie_jpg', CASE WHEN selfie THEN jpg ELSE NULL END, 'consent_text', consent));
      report := report || CASE WHEN (r->>'ok')::boolean AND ((r->>'completed')::boolean = (i = n)) THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] assinatura ' || i || ' de ' || n || ' (concluído só na última)' || E'\n';
    END LOOP;

    SELECT status INTO txt FROM public.esign_documents WHERE id = did;
    report := report || CASE WHEN txt = 'completed' THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] documento concluído' || E'\n';
    txt := public.esign_signature_level(did);
    report := report || CASE WHEN txt = CASE WHEN selfie THEN 'advanced' ELSE 'simple' END THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] nível=' || coalesce(txt, 'nulo') || E'\n';

    BEGIN
      PERFORM public.esign_store_final(did, b64, repeat('0', 64));
      report := report || 'FALHOU [' || step_name || '] aceitou hash incorreto' || E'\n';
    EXCEPTION WHEN OTHERS THEN
      report := report || 'PASSOU [' || step_name || '] hash incorreto recusado' || E'\n';
    END;
    PERFORM public.esign_store_final(did, b64, sha);
    BEGIN
      PERFORM public.esign_store_final(did, b64, sha);
      report := report || 'FALHOU [' || step_name || '] substituiu o PDF final' || E'\n';
    EXCEPTION WHEN OTHERS THEN
      report := report || 'PASSOU [' || step_name || '] PDF final não é substituído' || E'\n';
    END;

    BEGIN UPDATE public.esign_documents SET title = 'adulterado' WHERE id = did; report := report || 'FALHOU [' || step_name || '] alterou documento concluído' || E'\n';
    EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU [' || step_name || '] documento concluído travado' || E'\n'; END;
    BEGIN UPDATE public.esign_signers SET signature_png = 'x' WHERE document_id = did; report := report || 'FALHOU [' || step_name || '] alterou assinatura' || E'\n';
    EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU [' || step_name || '] assinatura travada' || E'\n'; END;
    BEGIN UPDATE public.esign_files SET data_base64 = 'x' WHERE document_id = did AND kind = 'original'; report := report || 'FALHOU [' || step_name || '] alterou original' || E'\n';
    EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU [' || step_name || '] original travado' || E'\n'; END;
    BEGIN DELETE FROM public.esign_events WHERE document_id = did; report := report || 'FALHOU [' || step_name || '] apagou trilha' || E'\n';
    EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU [' || step_name || '] trilha não apaga' || E'\n'; END;
    BEGIN PERFORM public.esign_delete_document(did); report := report || 'FALHOU [' || step_name || '] excluiu concluído' || E'\n';
    EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU [' || step_name || '] exclusão de concluído recusada' || E'\n'; END;

    r := public.esign_verify(doc->>'verification_code');
    report := report || CASE WHEN (r->>'chain_ok')::boolean AND r->>'status' = 'completed' AND r->>'final_sha256' = sha THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] verificação por código, trilha íntegra, eventos=' || (r->>'events') || E'\n';
    r := public.esign_verify_hash(sha);
    report := report || CASE WHEN r->>'match' = 'final' AND (r->>'signers_signed')::int = n THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] verificação por hash' || E'\n';
    report := report || CASE WHEN public.esign_verify_hash(repeat('a', 64)) IS NULL THEN 'PASSOU' ELSE 'FALHOU' END || ' [' || step_name || '] hash desconhecido não casa' || E'\n';
  END LOOP;

  raw := convert_to('%PDF-1.4' || repeat(E'
% teste', 20) || gen_random_uuid()::text, 'utf8');
  b64 := encode(raw, 'base64');
  sha := encode(extensions.digest(raw, 'sha256'), 'hex');
  doc := public.esign_create_document('Contrato ficticio cancelado', 'outro', NULL, false, false, now() + interval '1 day', b64, sha, 1,
    jsonb_build_array(jsonb_build_object('name', 'Pessoa Ficticia 1', 'cpf', cpfs[1], 'role', 'parte', 'kind', 'signer', 'require_selfie', false)), '[]'::jsonb);
  did := (doc->>'document_id')::uuid;
  PERFORM public.esign_extend_deadline(did, now() + interval '10 days');
  report := report || CASE WHEN (SELECT expires_at FROM public.esign_documents WHERE id = did) > now() + interval '9 days' THEN 'PASSOU' ELSE 'FALHOU' END || ' prazo prorrogado' || E'\n';
  report := report || CASE WHEN jsonb_typeof(public.esign_attention_list()) = 'array' THEN 'PASSOU' ELSE 'FALHOU' END || ' lista de atenção responde' || E'\n';
  PERFORM public.esign_cancel_document(did, 'teste');
  r := public.esign_sign(doc->'signers'->0->>'token', cpfs[1], doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', sig, 'consent_text', consent));
  report := report || CASE WHEN (r->>'ok')::boolean IS FALSE THEN 'PASSOU' ELSE 'FALHOU' END || ' documento cancelado não assina' || E'\n';
  BEGIN PERFORM public.esign_extend_deadline(did, now() + interval '20 days'); report := report || 'FALHOU cancelado foi prorrogado' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU cancelado não prorroga' || E'\n'; END;
  PERFORM public.esign_delete_document(did);
  report := report || 'PASSOU exclusão de documento não concluído (cascata sem erro)' || E'\n';

  RAISE EXCEPTION E'RESULTADO\n%', report;
END
$test$;
