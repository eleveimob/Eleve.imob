-- ELEVE: o sistema não tem WhatsApp, assistente de IA nem backup diário por função;
-- as tarefas agendadas desses módulos são removidas para não chamarem funções inexistentes.
DO $jobs$
DECLARE j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['eleve-ai-health-daily', 'eleve-whatsapp-followup', 'eleve-daily-backup-18h'] LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = j) THEN
      PERFORM cron.unschedule(j);
    END IF;
  END LOOP;
END $jobs$;
