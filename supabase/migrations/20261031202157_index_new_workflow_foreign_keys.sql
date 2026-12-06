
create index if not exists attendance_status_requests_broker_idx on public.attendance_status_requests(broker_id);
create index if not exists attendance_status_requests_requested_by_idx on public.attendance_status_requests(requested_by);
create index if not exists attendance_status_requests_decided_by_idx on public.attendance_status_requests(decided_by) where decided_by is not null;
create index if not exists festa_champions_alerts_broker_idx on public.festa_champions_alerts(broker_id);
create index if not exists festa_champions_campaigns_created_by_idx on public.festa_champions_campaigns(created_by);
create index if not exists lead_document_extractions_created_by_idx on public.lead_document_extractions(created_by);
create index if not exists lead_document_extractions_reviewed_by_idx on public.lead_document_extractions(reviewed_by) where reviewed_by is not null;
create index if not exists lead_rental_proposals_broker_idx on public.lead_rental_proposals(broker_id);
create index if not exists lead_rental_proposals_reviewed_by_idx on public.lead_rental_proposals(reviewed_by);
create index if not exists ranking_prize_events_actor_idx on public.ranking_prize_events(actor);
create index if not exists ranking_prize_snapshots_approved_by_idx on public.ranking_prize_snapshots(approved_by) where approved_by is not null;
create index if not exists ranking_prize_snapshots_received_by_idx on public.ranking_prize_snapshots(received_by) where received_by is not null;
