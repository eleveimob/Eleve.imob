-- Bot de WhatsApp: catálogo tratado (pacote eleve-ia) e retomada de contato após 10 minutos.

-- 1) Campos do catalogo_tratado.xlsx: bairro comercial, região, praia, vista, obra e o cartão pronto.
alter table public.property_listings
  add column if not exists commercial_name text,
  add column if not exists region text check (region is null or region in ('Norte', 'Centro', 'Sul')),
  add column if not exists beach_distance_m integer,
  add column if not exists sea_view boolean,
  add column if not exists furnished boolean,
  add column if not exists accepts_financing boolean,
  add column if not exists construction_status text,
  add column if not exists video_url text,
  add column if not exists card text;

-- 2) Retomada: no máximo uma por conversa.
alter table public.whatsapp_conversations add column if not exists followup_sent_at timestamptz;
create index if not exists whatsapp_conversations_followup_idx
  on public.whatsapp_conversations (last_message_at) where status = 'bot' and followup_sent_at is null;

-- 3) Token aleatório no Vault para o pg_cron chamar a função (nada para configurar à mão).
DO $secret$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'eleve_whatsapp_cron_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'eleve_whatsapp_cron_secret', 'Token do pg_cron para a retomada de contato do bot de WhatsApp');
  END IF;
END $secret$;

create or replace function public.eleve_verify_whatsapp_cron_token(_token text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(length(_token) = 64 and exists (
    select 1 from vault.decrypted_secrets d where d.name = 'eleve_whatsapp_cron_secret' and d.decrypted_secret = _token
  ), false)
$$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_whatsapp_cron_token(text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.eleve_verify_whatsapp_cron_token(text) from public, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.eleve_verify_whatsapp_cron_token(text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.eleve_verify_whatsapp_cron_token(text) to service_role'; END IF; END $g$;

-- 4) A cada minuto: quem está há 10 min sem responder ao bot recebe UMA retomada.
select cron.unschedule(jobid) from cron.job where jobname = 'eleve-whatsapp-followup';
select cron.schedule('eleve-whatsapp-followup', '* * * * *', $cron$
  select net.http_post(
    url := 'https://xomwypeogtrwghbcgnbf.supabase.co/functions/v1/whatsapp-bot',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-whatsapp-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'eleve_whatsapp_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
$cron$);
