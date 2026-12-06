CREATE TABLE IF NOT EXISTS public.ranking_prize_snapshots (
  year integer not null check(year between 2000 and 2200),
  month integer not null check(month between 1 and 12),
  category text not null check(category in ('count','vgv')),
  simulation jsonb not null,
  status text not null default 'simulated' check(status in ('simulated','pending_definition','approved','received')),
  description text,
  usage_date date,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  received_at timestamptz,
  received_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(year,month,category)
);
CREATE TABLE IF NOT EXISTS public.ranking_prize_events (
  id uuid primary key default gen_random_uuid(),
  year integer not null,
  month integer not null,
  category text not null,
  action text not null,
  actor uuid not null references auth.users(id),
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
CREATE INDEX IF NOT EXISTS ranking_prize_events_period_idx ON public.ranking_prize_events(year,month,category,occurred_at desc);
ALTER TABLE public.ranking_prize_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ranking_prize_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ranking_prize_snapshots, public.ranking_prize_events FROM public,anon,authenticated;
GRANT SELECT ON public.ranking_prize_snapshots,public.ranking_prize_events TO authenticated;
DROP POLICY IF EXISTS ranking_prize_manager_read ON public.ranking_prize_snapshots;
CREATE POLICY ranking_prize_manager_read ON public.ranking_prize_snapshots FOR SELECT TO authenticated USING (public.is_admin((SELECT auth.uid())));
DROP POLICY IF EXISTS ranking_prize_event_manager_read ON public.ranking_prize_events;
CREATE POLICY ranking_prize_event_manager_read ON public.ranking_prize_events FOR SELECT TO authenticated USING (public.is_admin((SELECT auth.uid())));
