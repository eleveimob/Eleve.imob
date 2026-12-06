-- Retomada de contato do WhatsApp: o agendador roda a cada minuto, mas só chama a Edge Function quando existe alguma
-- conversa candidata. Antes eram ~1.440 chamadas por dia mesmo sem nenhuma conversa em andamento.
--
-- O filtro abaixo é exatamente o primeiro filtro da própria função (runFollowups): conversa com o bot, retomada ainda não
-- enviada e última mensagem entre 9 e 65 minutos atrás. As demais regras (cliente se despediu, horário das 8h às 21h,
-- recusa de contato etc.) continuam sendo aplicadas pela função, então o comportamento para o cliente não muda.
-- O token continua vindo do Vault (nada fica no código).
select cron.unschedule(jobid) from cron.job where jobname = 'eleve-whatsapp-followup';
select cron.schedule('eleve-whatsapp-followup', '* * * * *', $cron$
  select net.http_post(
    url := 'https://mtgpavscqncsyhraoiaa.supabase.co/functions/v1/whatsapp-bot',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-whatsapp-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'eleve_whatsapp_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (
    select 1
    from public.whatsapp_conversations c
    where c.status = 'bot'
      and c.followup_sent_at is null
      and c.last_message_at between now() - interval '65 minutes' and now() - interval '9 minutes'
  )
$cron$);
