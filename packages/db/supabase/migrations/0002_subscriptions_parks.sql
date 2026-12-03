create type public.subscription_plan as enum (
  'listing', 'ordering', 'combo', 'featured', 'park_addon'
);
create type public.subscription_status as enum (
  'trialing', 'active', 'past_due', 'canceled', 'incomplete'
);

create table public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  merchant_id            uuid not null references public.merchants(id) on delete cascade,
  stripe_subscription_id text not null unique,
  plan                   public.subscription_plan not null,
  status                 public.subscription_status not null,
  current_period_start   timestamptz not null,
  current_period_end     timestamptz not null,
  cancel_at_period_end   boolean not null default false,
  price_cents            integer not null,
  prepay_annual          boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index on public.subscriptions (merchant_id, status);
create trigger subs_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();

create table public.parks (
  id                  uuid primary key default gen_random_uuid(),
  town_id             uuid not null references public.towns(id) on delete restrict,
  slug                text not null,
  name                text not null,
  concierge_config    jsonb not null default '{}'::jsonb,
  hero_image_url      text,
  contact_email       text,
  contract_signed_at  timestamptz,
  contract_expires_at timestamptz,
  exclusivity_radius_postcodes text[] not null default '{}',
  created_at          timestamptz not null default now(),
  unique (town_id, slug)
);

create table public.park_merchants (
  park_id           uuid not null references public.parks(id) on delete cascade,
  merchant_id       uuid not null references public.merchants(id) on delete cascade,
  delivery_radius_m integer not null default 5000,
  added_at          timestamptz not null default now(),
  primary key (park_id, merchant_id)
);
create index on public.park_merchants (merchant_id);

alter table public.subscriptions enable row level security;
alter table public.parks enable row level security;
alter table public.park_merchants enable row level security;

create policy "subs: owner read" on public.subscriptions for select using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid())
);
create policy "parks: public read" on public.parks for select using (true);
create policy "park_merchants: public read for active" on public.park_merchants for select using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.status = 'active')
);
