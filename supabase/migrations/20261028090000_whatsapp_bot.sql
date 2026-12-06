-- Chatbot de WhatsApp (API oficial da Meta): imóveis do feed XML dos portais, conversas e mensagens.
-- Só a função whatsapp-bot (service role) grava. A equipe lê pelo sistema: o gestor vê tudo; o corretor, as conversas dos seus leads.

-- Imóveis lidos do feed XML (o mesmo que vai para o Canal Pro/ZAP). O bot só oferece o que está aqui e ativo.
create table if not exists public.property_listings (
  code text primary key check (char_length(code) <= 80),
  title text check (title is null or char_length(title) <= 300),
  transaction text check (transaction is null or transaction in ('venda', 'aluguel', 'venda_aluguel')),
  property_type text check (property_type is null or char_length(property_type) <= 80),
  city text check (city is null or char_length(city) <= 120),
  neighborhood text check (neighborhood is null or char_length(neighborhood) <= 120),
  price numeric(14, 2),
  rent_price numeric(14, 2),
  condo_fee numeric(12, 2),
  iptu numeric(12, 2),
  bedrooms integer,
  suites integer,
  bathrooms integer,
  parking integer,
  area numeric(12, 2),
  description text check (description is null or char_length(description) <= 6000),
  url text check (url is null or char_length(url) <= 600),
  photos text[] not null default '{}',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists property_listings_search_idx on public.property_listings (active, transaction, city, neighborhood);

alter table public.property_listings enable row level security;
revoke all on public.property_listings from anon, authenticated;
grant select on public.property_listings to authenticated;
drop policy if exists "imóveis do feed: equipe lê" on public.property_listings;
create policy "imóveis do feed: equipe lê" on public.property_listings for select to authenticated using (true);

-- Uma conversa por número de WhatsApp. status: bot (o bot responde), human (a equipe assumiu), closed (encerrada).
create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (char_length(phone) <= 20),
  contact_name text check (contact_name is null or char_length(contact_name) <= 160),
  status text not null default 'bot' check (status in ('bot', 'human', 'closed')),
  lead_id uuid references public.leads(id) on delete set null,
  profile jsonb not null default '{}'::jsonb,
  bot_replies_today integer not null default 0,
  bot_replies_day date,
  last_inbound_at timestamptz,
  last_message_at timestamptz not null default now(),
  handed_off_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_conversations_recent_idx on public.whatsapp_conversations (last_message_at desc);

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  author text not null check (author in ('customer', 'bot', 'human', 'system')),
  body text not null check (char_length(body) <= 4096),
  wa_id text unique,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_messages_conversation_idx on public.whatsapp_messages (conversation_id, created_at);

alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_conversations from anon, authenticated;
revoke all on public.whatsapp_messages from anon, authenticated;
grant select, update on public.whatsapp_conversations to authenticated;
grant select on public.whatsapp_messages to authenticated;

-- Gestor vê todas; corretor vê as conversas ligadas a um lead que ele pode ver (a regra dos leads decide).
drop policy if exists "conversas whatsapp: leitura" on public.whatsapp_conversations;
create policy "conversas whatsapp: leitura" on public.whatsapp_conversations for select to authenticated using (
  public.is_admin(auth.uid()) or (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id))
);
-- Assumir a conversa (status human) ou devolver ao bot: quem vê a conversa pode mudar o status.
drop policy if exists "conversas whatsapp: assumir" on public.whatsapp_conversations;
create policy "conversas whatsapp: assumir" on public.whatsapp_conversations for update to authenticated
  using (public.is_admin(auth.uid()) or (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id)))
  with check (public.is_admin(auth.uid()) or (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id)));
revoke update on public.whatsapp_conversations from authenticated;
grant update (status) on public.whatsapp_conversations to authenticated;

drop policy if exists "mensagens whatsapp: leitura" on public.whatsapp_messages;
create policy "mensagens whatsapp: leitura" on public.whatsapp_messages for select to authenticated using (
  exists (select 1 from public.whatsapp_conversations c where c.id = conversation_id)
);
