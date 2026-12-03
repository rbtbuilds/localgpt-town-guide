-- 0012: merchant ingest staging. Raw scraped business records land here before
-- normalise/match/merge. Service-role only (the ingest script writes; no public
-- or authenticated access). Personal data handling is gated by WS6.
create table public.merchant_ingest_staging (
  id           uuid primary key default gen_random_uuid(),
  town_id      uuid not null references public.towns(id) on delete cascade,
  source       text not null,                 -- e.g. 'google_maps'
  source_ref   text,                          -- stable id from the source if any
  raw          jsonb not null,                -- the raw scraped record, verbatim
  fetched_at   timestamptz not null default now(),
  processed_at timestamptz,                    -- set when merged
  merchant_id  uuid references public.merchants(id) on delete set null,
  unique (source, source_ref)
);
create index on public.merchant_ingest_staging (town_id, processed_at);

alter table public.merchant_ingest_staging enable row level security;
-- No policies: only the service role (which bypasses RLS) reads/writes. RLS
-- enabled with zero policies = locked to service role, consistent with bookings.
