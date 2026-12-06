
alter table public.lead_documents add column if not exists sha256 text;
alter table public.lead_documents drop constraint if exists lead_documents_sha256_format;
alter table public.lead_documents add constraint lead_documents_sha256_format
check(sha256 is null or sha256 ~ '^[0-9a-f]{64}$');
create unique index if not exists lead_documents_dedupe_hash
on public.lead_documents(lead_id,kind,sha256) where sha256 is not null;
