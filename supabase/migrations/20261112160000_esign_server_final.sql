-- PDF final e certificado gerados NO SERVIDOR (Edge Function esign-finalize), sem depender de alguém da equipe abrir o sistema.
-- Mantém tudo da auditoria: o PDF final é gravado uma única vez, o SHA-256 é recalculado no banco, o documento concluído continua travado
-- e o evento final_generated entra na trilha encadeada (agora com "by": "servidor"). As funções abaixo só existem para a chave de serviço
-- (service_role); nenhum usuário nem visitante anônimo consegue chamá-las. Idempotente.

-- 1) Segredo do agendador (cofre): criado uma vez, nunca aparece em código.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'eleve_esign_finalize_cron') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'eleve_esign_finalize_cron', 'Agendador do esign-finalize');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.esign_verify_finalize_token(_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(length(_token) = 64 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets d WHERE d.name = 'eleve_esign_finalize_cron' AND d.decrypted_secret = _token
  ), false)
$$;

-- 2) Documentos concluídos que ainda não têm PDF final (os mais antigos primeiro).
CREATE OR REPLACE FUNCTION public.esign_pending_finals(_limit integer DEFAULT 3)
RETURNS TABLE (document_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT d.id FROM public.esign_documents d
  WHERE d.status = 'completed'
    AND NOT EXISTS (SELECT 1 FROM public.esign_files f WHERE f.document_id = d.id AND f.kind = 'final')
  ORDER BY d.completed_at NULLS LAST
  LIMIT greatest(1, least(coalesce(_limit, 3), 10))
$$;

-- 3) Quem tem o link de um signatário pode pedir a geração do PDF do SEU documento já concluído (a função só gera o que já é devido).
CREATE OR REPLACE FUNCTION public.esign_completed_document_for_token(_token text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT s.document_id FROM public.esign_signers s
  JOIN public.esign_documents d ON d.id = s.document_id
  WHERE s.token_hash = public.esign_sha256(_token) AND d.status = 'completed'
    AND NOT EXISTS (SELECT 1 FROM public.esign_files f WHERE f.document_id = d.id AND f.kind = 'final')
$$;

-- 4) Gravação do PDF final pelo servidor: mesmas regras de esign_store_final (uma vez só, hash recalculado, cabeçalho %PDF-), sem depender de sessão.
CREATE OR REPLACE FUNCTION public.esign_store_final_server(_document_id uuid, _file_base64 text, _sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE raw bytea; real_sha text; inserted integer;
BEGIN
  IF _sha256 !~ '^[0-9a-f]{64}$' OR _file_base64 IS NULL OR length(_file_base64) < 100 OR length(_file_base64) > 48000000 THEN RAISE EXCEPTION 'Arquivo final inválido.'; END IF;
  PERFORM 1 FROM public.esign_documents WHERE id = _document_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.esign_documents WHERE id = _document_id AND status = 'completed') THEN RAISE EXCEPTION 'O documento ainda não foi assinado por todos.'; END IF;
  IF EXISTS (SELECT 1 FROM public.esign_files WHERE document_id = _document_id AND kind = 'final') THEN RAISE EXCEPTION 'O PDF final já foi gerado e está travado: não pode ser substituído.'; END IF;
  raw := decode(_file_base64, 'base64');
  IF convert_from(substring(raw from 1 for 5), 'LATIN1') <> '%PDF-' THEN RAISE EXCEPTION 'O arquivo final não é um PDF.'; END IF;
  real_sha := encode(extensions.digest(raw, 'sha256'), 'hex');
  IF real_sha <> _sha256 THEN RAISE EXCEPTION 'A impressão digital informada não confere com o arquivo.'; END IF;
  INSERT INTO public.esign_files (document_id, kind, data_base64, sha256) VALUES (_document_id, 'final', _file_base64, real_sha) ON CONFLICT (document_id, kind) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN RAISE EXCEPTION 'O PDF final já foi gerado e está travado: não pode ser substituído.'; END IF;
  UPDATE public.esign_documents SET final_sha256 = real_sha WHERE id = _document_id;
  PERFORM public.esign_log(_document_id, NULL, 'final_generated', jsonb_build_object('sha256', real_sha, 'by', 'servidor'));
END;
$$;

REVOKE ALL ON FUNCTION public.esign_verify_finalize_token(text), public.esign_pending_finals(integer), public.esign_completed_document_for_token(text), public.esign_store_final_server(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.esign_verify_finalize_token(text), public.esign_pending_finals(integer), public.esign_completed_document_for_token(text), public.esign_store_final_server(uuid, text, text) TO service_role;

-- 5) A cada 5 minutos, o servidor gera o que ficou pendente (rede de segurança: o signatário que conclui já pede na hora).
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'eleve-esign-finalize';
SELECT cron.schedule('eleve-esign-finalize', '*/5 * * * *', $cron$
  SELECT net.http_post(
    url := 'https://xomwypeogtrwghbcgnbf.supabase.co/functions/v1/esign-finalize',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-esign-finalize-cron', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'eleve_esign_finalize_cron')),
    body := '{}'::jsonb
  );
$cron$);
