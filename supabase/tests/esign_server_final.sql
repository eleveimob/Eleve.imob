-- PDF final gerado pelo servidor: só a chave de serviço chama as funções, só documento concluído, gravação uma única vez, hash recalculado no banco.
-- Transação que termina em erro de propósito: NADA fica gravado. Dados fictícios. A saída é a mensagem do erro final (uma linha PASSOU/FALHOU por verificação).
DO $test$
DECLARE
  admin_id uuid := (SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'admin' WHERE p.approved IS TRUE LIMIT 1);
  report text := '';
  raw bytea; b64 text; sha text; doc jsonb; r jsonb; did uuid; tok text; n integer; pdf bytea; pdf64 text; pdfsha text; hit boolean;
  png text := 'data:image/png;base64,' || encode('\x89504e470d0a1a0a'::bytea || decode(repeat('22', 400), 'hex'), 'base64');
  sigs jsonb := jsonb_build_array(jsonb_build_object('name', 'Pessoa Ficticia', 'cpf', '529.982.247-25', 'role', 'parte', 'kind', 'signer', 'require_selfie', false));
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  raw := convert_to('%PDF-1.4 ficticio ' || gen_random_uuid()::text || repeat(' x', 60), 'utf8'); b64 := encode(raw, 'base64'); sha := encode(extensions.digest(raw, 'sha256'), 'hex');
  doc := public.esign_create_document('Fict final servidor', 'outro', NULL, false, false, NULL, b64, sha, 1, sigs, '[]'::jsonb); did := (doc->>'document_id')::uuid; tok := doc->'signers'->0->>'token';
  pdf := convert_to('%PDF-1.4 final ficticio ' || gen_random_uuid()::text || repeat(' y', 80), 'utf8'); pdf64 := encode(pdf, 'base64'); pdfsha := encode(extensions.digest(pdf, 'sha256'), 'hex');

  -- documento ainda não concluído: o link não libera geração e a gravação é recusada
  SET LOCAL ROLE service_role;
  report := report || CASE WHEN public.esign_completed_document_for_token(tok) IS NULL THEN 'PASSOU' ELSE 'FALHOU' END || ' documento pendente não pede PDF final' || E'\n';
  BEGIN PERFORM public.esign_store_final_server(did, pdf64, pdfsha); report := report || 'FALHOU gravou final de documento não concluído' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || CASE WHEN SQLERRM LIKE '%ainda não foi assinado%' THEN 'PASSOU' ELSE 'FALHOU' END || ' final de documento não concluído é recusado' || E'\n'; END;
  RESET ROLE;

  -- conclui (1 signatário)
  PERFORM set_config('request.jwt.claim.sub', '', true);
  r := public.esign_sign(tok, '529.982.247-25', doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', png, 'consent_text', 'Declaro que li e aceito assinar eletronicamente (teste).'));
  report := report || CASE WHEN (r->>'completed')::boolean THEN 'PASSOU' ELSE 'FALHOU' END || ' documento concluído' || E'\n';

  -- quem não é a chave de serviço não chama nenhuma das funções do servidor (anon e usuário logado)
  SET LOCAL ROLE anon;
  BEGIN PERFORM public.esign_pending_finals(3); report := report || 'FALHOU anon listou pendentes' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN report := report || 'PASSOU anon não lista pendentes' || E'\n'; END;
  BEGIN PERFORM public.esign_store_final_server(did, pdf64, pdfsha); report := report || 'FALHOU anon gravou final' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN report := report || 'PASSOU anon não grava final pelo servidor' || E'\n'; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.esign_store_final_server(did, pdf64, pdfsha); report := report || 'FALHOU usuário logado gravou final pelo servidor' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN report := report || 'PASSOU usuário logado não usa a gravação do servidor' || E'\n'; END;
  BEGIN PERFORM public.esign_verify_finalize_token(repeat('a', 64)); report := report || 'FALHOU usuário logado testou o segredo do agendador' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN report := report || 'PASSOU usuário logado não testa o segredo do agendador' || E'\n'; END;
  RESET ROLE;

  -- chave de serviço: lista, grava uma vez, hash recalculado, segunda gravação recusada
  SET LOCAL ROLE service_role;
  SELECT EXISTS (SELECT 1 FROM public.esign_pending_finals(10) WHERE document_id = did) INTO hit;
  report := report || CASE WHEN hit THEN 'PASSOU' ELSE 'FALHOU' END || ' documento concluído aparece nos pendentes' || E'\n';
  BEGIN PERFORM public.esign_store_final_server(did, pdf64, repeat('0', 64)); report := report || 'FALHOU aceitou hash errado' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || CASE WHEN SQLERRM LIKE '%não confere%' THEN 'PASSOU' ELSE 'FALHOU' END || ' hash informado errado é recusado' || E'\n'; END;
  BEGIN PERFORM public.esign_store_final_server(did, encode('nao e pdf nenhum, so texto comprido o bastante para passar do tamanho minimo de cem caracteres aqui ok ok ok'::bytea, 'base64'), repeat('0', 64)); report := report || 'FALHOU aceitou arquivo que não é PDF' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || 'PASSOU arquivo que não é PDF é recusado' || E'\n'; END;
  PERFORM public.esign_store_final_server(did, pdf64, pdfsha);
  RESET ROLE;
  SELECT count(*) INTO n FROM public.esign_files WHERE document_id = did AND kind = 'final' AND sha256 = pdfsha;
  report := report || CASE WHEN n = 1 AND (SELECT final_sha256 FROM public.esign_documents WHERE id = did) = pdfsha THEN 'PASSOU' ELSE 'FALHOU' END || ' PDF final gravado com o hash recalculado no banco' || E'\n';
  SELECT count(*) INTO n FROM public.esign_events WHERE document_id = did AND event = 'final_generated' AND meta->>'by' = 'servidor';
  report := report || CASE WHEN n = 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' trilha registra final_generated pelo servidor' || E'\n';
  SET LOCAL ROLE service_role;
  BEGIN PERFORM public.esign_store_final_server(did, pdf64, pdfsha); report := report || 'FALHOU substituiu o PDF final' || E'\n';
  EXCEPTION WHEN OTHERS THEN report := report || CASE WHEN SQLERRM LIKE '%travado%' THEN 'PASSOU' ELSE 'FALHOU' END || ' segunda gravação é recusada (travado)' || E'\n'; END;
  SELECT EXISTS (SELECT 1 FROM public.esign_pending_finals(10) WHERE document_id = did) INTO hit;
  report := report || CASE WHEN NOT hit THEN 'PASSOU' ELSE 'FALHOU' END || ' depois de gravado não aparece mais nos pendentes' || E'\n';
  RESET ROLE;

  RAISE EXCEPTION E'\n%', report;
END
$test$;
