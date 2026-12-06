-- Revisão independente da rodada 2: a consulta dos avisos só olha documentos que podem gerar aviso (sem varrer os concluídos antigos),
-- o texto do aviso de conclusão não promete um PDF que ainda pode não existir, e a limpeza do limite de consultas usa índice.
CREATE INDEX IF NOT EXISTS esign_verify_misses_bucket_idx ON public.esign_verify_misses (bucket);

CREATE OR REPLACE FUNCTION public.esign_notification_targets()
RETURNS TABLE (event text, document_id uuid, user_id uuid, title text, detail text, bucket text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH d AS (
    SELECT x.id, x.title, x.status, x.expires_at, x.completed_at, x.created_by,
      coalesce((SELECT max(e.created_at) FROM public.esign_events e WHERE e.document_id = x.id), x.created_at) AS last_activity,
      coalesce((SELECT string_agg(s.name, ', ' ORDER BY s.order_index) FROM public.esign_signers s WHERE s.document_id = x.id AND s.kind <> 'cc' AND s.status IN ('pending', 'viewed')), '') AS waiting
    FROM public.esign_documents x
    WHERE (x.status IN ('pending', 'in_progress') OR (x.status = 'completed' AND x.completed_at > now() - interval '2 days') OR (x.status = 'refused'))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = x.created_by AND p.approved IS TRUE)
  )
  SELECT 'completed'::text, d.id, d.created_by, d.title, 'Todos assinaram. Abra a central de assinaturas para conferir o PDF final com certificado.'::text, 'done'::text
    FROM d WHERE d.status = 'completed' AND d.completed_at > now() - interval '2 days'
  UNION ALL
  SELECT 'refused', d.id, d.created_by, d.title,
    coalesce((SELECT s.name FROM public.esign_signers s WHERE s.document_id = d.id AND s.status = 'refused' ORDER BY s.refused_at DESC LIMIT 1), 'Um signatário') || ' recusou assinar.', 'refused'
    FROM d WHERE d.status = 'refused' AND EXISTS (SELECT 1 FROM public.esign_signers s WHERE s.document_id = d.id AND s.refused_at > now() - interval '2 days')
  UNION ALL
  SELECT 'soon', d.id, d.created_by, d.title,
    'O prazo vence em ' || to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Aguardando: ' || d.waiting ELSE '' END || '.',
    to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'YYYYMMDD')
    FROM d WHERE d.status IN ('pending', 'in_progress') AND d.expires_at >= now() AND d.expires_at < now() + interval '2 days'
  UNION ALL
  SELECT 'expired', d.id, d.created_by, d.title,
    'O prazo venceu em ' || to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Faltam: ' || d.waiting ELSE '' END || '. Prorrogue ou cancele.',
    to_char(d.expires_at AT TIME ZONE 'America/Sao_Paulo', 'YYYYMMDD')
    FROM d WHERE d.status IN ('pending', 'in_progress') AND d.expires_at < now() AND d.expires_at > now() - interval '3 days'
  UNION ALL
  SELECT 'stalled', d.id, d.created_by, d.title,
    'Sem movimento desde ' || to_char(d.last_activity AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') || CASE WHEN d.waiting <> '' THEN '. Aguardando: ' || d.waiting ELSE '' END || '.',
    floor(extract(epoch FROM now()) / 259200)::bigint::text
    FROM d WHERE d.status IN ('pending', 'in_progress') AND (d.expires_at IS NULL OR d.expires_at >= now() + interval '2 days') AND d.last_activity < now() - interval '3 days';
$function$;
DO $g$ BEGIN IF to_regprocedure('public.esign_notification_targets()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.esign_notification_targets() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.esign_notification_targets()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.esign_notification_targets() TO service_role'; END IF; END $g$;
