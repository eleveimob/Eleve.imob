alter table public.financial_payments
add column if not exists coordinator_broker_id uuid references public.brokers(id) on delete restrict,
add column if not exists coordination_share_pct numeric(5,2) not null default 0,
add column if not exists coordination_amount numeric(14,2) not null default 0;
alter table public.financial_payments drop constraint if exists financial_payments_coordination_nonnegative;
alter table public.financial_payments add constraint financial_payments_coordination_nonnegative check(
coordination_amount >= 0 and coordination_share_pct in (0,5)
and (coordinator_broker_id is null and coordination_amount=0 and coordination_share_pct=0
or coordinator_broker_id is not null and coordination_share_pct=5)
);
alter table public.financial_participant_allocations drop constraint if exists financial_participant_allocations_role_check;
alter table public.financial_participant_allocations add constraint financial_participant_allocations_role_check
check (role in ('venda','captacao','gerencia','coordenacao'));
create index if not exists financial_payments_coordinator_idx on public.financial_payments(coordinator_broker_id) where coordinator_broker_id is not null;
notify pgrst,'reload schema';