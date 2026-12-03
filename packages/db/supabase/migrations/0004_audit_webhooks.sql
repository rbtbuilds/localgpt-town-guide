create table public.processed_webhooks (
  event_id     text primary key,
  source       text not null,
  processed_at timestamptz not null default now()
);

create table public.audit_log (
  id           bigserial primary key,
  actor_id     uuid,
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  before_jsonb jsonb,
  after_jsonb  jsonb,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index on public.audit_log (entity_type, entity_id, created_at desc);
create index on public.audit_log (actor_id, created_at desc);

alter table public.audit_log enable row level security;
-- Service-role only; no public policies.
