-- Registro das entregas dos portais (Canal Pro / Chaves na Mão): o gestor vê o que chegou, o que foi recusado e por quê.
create table if not exists public.lead_webhook_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null,
  outcome text not null check (outcome in ('received', 'duplicate', 'unauthorized', 'invalid', 'error', 'test')),
  http_code integer,
  detail text check (detail is null or char_length(detail) <= 300),
  lead_id uuid references public.leads(id) on delete set null
);
create index if not exists lead_webhook_events_recent_idx on public.lead_webhook_events (source, created_at desc);

alter table public.lead_webhook_events enable row level security;
revoke all on public.lead_webhook_events from anon, authenticated;
grant select on public.lead_webhook_events to authenticated;
drop policy if exists "gestor lê entregas dos portais" on public.lead_webhook_events;
create policy "gestor lê entregas dos portais" on public.lead_webhook_events for select to authenticated using (public.is_admin());
