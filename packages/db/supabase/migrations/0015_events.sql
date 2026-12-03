-- Local events: deduped, upcoming "what's on" data, written by the events
-- poller (apps/web/scripts/poll-events.ts) and surfaced on /events plus the
-- LocalGPT query_events tool. Read-only to the public; only the service-role
-- key (poller / cron) writes.

create table public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  slug        text not null,
  town_slug   text not null,
  start_at    timestamptz not null,
  end_at      timestamptz,
  all_day     boolean not null default false,
  venue       text,
  description text,
  image_url   text,
  category    text,
  cost        text,
  source      text,
  source_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Dedup key for upsert (onConflict): a given event slug is unique per town.
create unique index events_slug_town_uq on public.events (slug, town_slug);
-- Range scans for "upcoming" queries (start_at >= now order asc).
create index events_start_at_idx on public.events (start_at);

alter table public.events enable row level security;

-- Public read (mirrors towns / parks "public read" policy style in 0001/0002).
create policy "events: public read" on public.events for select using (true);

-- Touch updated_at on write (reuses the trigger fn defined in 0001).
create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();
