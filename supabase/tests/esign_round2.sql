-- Rodada 2 da assinatura: limite da verificação pública, limite de aberturas na trilha, hashes de acesso ocultos à equipe
-- e destinatários dos avisos automáticos. Tudo em transação que termina em erro de propósito: NADA fica gravado.
-- Dados fictícios. A saída é a mensagem do erro final (uma linha PASSOU/FALHOU por verificação).
DO $test$
DECLARE
  admin_id uuid := (SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'admin' WHERE p.approved IS TRUE LIMIT 1);
  report text := '';
  raw bytea; b64 text; sha text; doc jsonb; r jsonb; i integer; n integer; tok text;
  cpf text := '529.982.247-25';
  ids uuid[] := '{}'; d_done uuid; d_soon uuid; d_exp uuid; d_stall uuid; d_ok uuid; d_ref uuid; ev text;
  sigs jsonb := jsonb_build_array(jsonb_build_object('name', 'Pessoa Ficticia', 'cpf', '529.982.247-25', 'role', 'parte', 'kind', 'signer', 'require_selfie', false));
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.20","x-forwarded-for":"1.1.1.1, 198.51.100.20"}', true);

  report := report || CASE WHEN public.esign_client_ip() = '198.51.100.20' THEN 'PASSOU' ELSE 'FALHOU' END || ' IP vem do cabeçalho da borda, não do primeiro X-Forwarded-For' || E'\n';

  -- 1) verificação pública: 20 erros por IP bloqueiam a 21a consulta (até com código certo)
  FOR i IN 1..20 LOOP PERFORM public.esign_verify('ZZZZ-0000-' || lpad(i::text, 4, '0')); END LOOP;
  r := public.esign_verify('ZZZZ-0000-9999');
  report := report || CASE WHEN (r->>'rate_limited')::boolean IS TRUE THEN 'PASSOU' ELSE 'FALHOU' END || ' 21a consulta errada é bloqueada' || E'\n';
  r := public.esign_verify_hash(repeat('a', 64));
  report := report || CASE WHEN (r->>'rate_limited')::boolean IS TRUE THEN 'PASSOU' ELSE 'FALHOU' END || ' consulta por hash também é bloqueada' || E'\n';
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.21"}', true);
  report := report || CASE WHEN public.esign_verify('ZZZZ-0000-0001') IS NULL THEN 'PASSOU' ELSE 'FALHOU' END || ' outro IP não é afetado' || E'\n';

  -- 2) documentos em vários estados
  raw := convert_to('%PDF-1.4 ficticio ' || gen_random_uuid()::text || repeat(' x', 60), 'utf8'); b64 := encode(raw, 'base64'); sha := encode(extensions.digest(raw, 'sha256'), 'hex');
  doc := public.esign_create_document('Fict concluido', 'outro', NULL, false, false, NULL, b64, sha, 1, sigs, '[]'::jsonb); d_done := (doc->>'document_id')::uuid;
  tok := doc->'signers'->0->>'token';
  r := public.esign_sign(tok, cpf, doc->'signers'->0->>'access_code', jsonb_build_object('signature_png', 'data:image/png;base64,iVBORw0KGgo=', 'consent_text', 'Declaro que li e aceito assinar (teste).'));

  -- aberturas do link: 6 chamadas seguidas geram 1 evento
  doc := public.esign_create_document('Fict aberturas', 'outro', NULL, false, false, NULL, b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); d_ok := (doc->>'document_id')::uuid;
  FOR i IN 1..6 LOOP PERFORM public.esign_open(doc->'signers'->0->>'token'); END LOOP;
  SELECT count(*) INTO n FROM public.esign_events WHERE document_id = d_ok AND event = 'link_opened';
  report := report || CASE WHEN n = 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' 6 aberturas seguidas gravam 1 evento (' || n || ')' || E'\n';

  -- hashes de acesso ocultos à equipe (papel authenticated)
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM token_hash FROM public.esign_signers LIMIT 1;
    RESET ROLE;
    report := report || 'FALHOU equipe leu token_hash' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    report := report || 'PASSOU equipe não lê token_hash' || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM access_code_hash FROM public.esign_signers LIMIT 1;
    RESET ROLE;
    report := report || 'FALHOU equipe leu access_code_hash' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    report := report || 'PASSOU equipe não lê access_code_hash' || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM (SELECT id, name, status, signature_png, selfie_jpg FROM public.esign_signers WHERE document_id = d_done) t;
    RESET ROLE;
    report := report || CASE WHEN n = 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' equipe continua lendo as colunas necessárias (' || n || ')' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    report := report || 'FALHOU leitura das colunas necessárias: ' || SQLERRM || E'\n';
  END;

  -- 3) avisos: expirando, expirado, parado, recusado, concluído
  doc := public.esign_create_document('Fict expirando', 'outro', NULL, false, false, now() + interval '1 day', b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); d_soon := (doc->>'document_id')::uuid;
  doc := public.esign_create_document('Fict vencido', 'outro', NULL, false, false, now() + interval '1 day', b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); d_exp := (doc->>'document_id')::uuid;
  doc := public.esign_create_document('Fict parado', 'outro', NULL, false, false, NULL, b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); d_stall := (doc->>'document_id')::uuid;
  doc := public.esign_create_document('Fict recusado', 'outro', NULL, false, false, NULL, b64, encode(extensions.digest(convert_to(gen_random_uuid()::text, 'utf8'), 'sha256'), 'hex'), 1, sigs, '[]'::jsonb); d_ref := (doc->>'document_id')::uuid;
  r := public.esign_refuse(doc->'signers'->0->>'token', cpf, doc->'signers'->0->>'access_code', 'motivo ficticio');

  -- envelhece (sem os gatilhos, só neste teste): vencido ontem, parado há 5 dias
  SET LOCAL session_replication_role = replica;
  UPDATE public.esign_documents SET expires_at = now() - interval '1 day' WHERE id = d_exp;
  UPDATE public.esign_documents SET created_at = now() - interval '6 days' WHERE id = d_stall;
  UPDATE public.esign_events SET created_at = now() - interval '5 days' WHERE document_id = d_stall;
  SET LOCAL session_replication_role = origin;

  FOREACH ev IN ARRAY ARRAY['completed', 'soon', 'expired', 'stalled', 'refused'] LOOP
    SELECT count(*) INTO n FROM public.esign_notification_targets() t
      WHERE t.event = ev AND t.document_id = CASE ev WHEN 'completed' THEN d_done WHEN 'soon' THEN d_soon WHEN 'expired' THEN d_exp WHEN 'stalled' THEN d_stall ELSE d_ref END AND t.user_id = admin_id;
    report := report || CASE WHEN n = 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' aviso "' || ev || '" para o remetente (' || n || ')' || E'\n';
  END LOOP;
  SELECT count(*) INTO n FROM public.esign_notification_targets() t WHERE t.document_id = d_ok AND t.event IN ('soon', 'expired', 'stalled');
  report := report || CASE WHEN n = 0 THEN 'PASSOU' ELSE 'FALHOU' END || ' documento em dia não gera aviso' || E'\n';
  SELECT count(*) INTO n FROM public.esign_notification_targets() t WHERE t.document_id = d_exp AND t.event = 'stalled';
  report := report || CASE WHEN n = 0 THEN 'PASSOU' ELSE 'FALHOU' END || ' vencido não repete como parado' || E'\n';
  -- a chave de deduplicação muda ao prorrogar (nova data) e se repete igual na mesma janela
  SELECT count(DISTINCT t.bucket) INTO n FROM public.esign_notification_targets() t, public.esign_notification_targets() u WHERE t.event = 'soon' AND u.event = 'soon' AND t.document_id = u.document_id AND t.bucket = u.bucket;
  report := report || CASE WHEN n >= 1 THEN 'PASSOU' ELSE 'FALHOU' END || ' chave de deduplicação estável entre execuções' || E'\n';

  RAISE EXCEPTION E'RESULTADO\n%', report;
END
$test$;
