create table public.towns (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  domain       text not null unique,
  name         text not null,
  config_jsonb jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index on public.towns (domain);

create type public.merchant_status as enum ('pending', 'active', 'paused', 'cancelled');
create type public.merchant_category as enum (
  'takeaway', 'restaurant', 'cafe', 'pub',
  'retail', 'pharmacy', 'salon', 'services', 'other'
);

create table public.merchants (
  id                  uuid primary key default gen_random_uuid(),
  town_id             uuid not null references public.towns(id) on delete restrict,
  slug                text not null,
  name                text not null,
  category            public.merchant_category not null,
  status              public.merchant_status not null default 'pending',
  owner_user_id       uuid references auth.users(id) on delete set null,
  stripe_customer_id  text unique,
  stripe_account_id   text,                         -- Reserved for Phase 2 Stripe Connect
  contact_email       text not null,
  contact_phone       text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (town_id, slug)
);
create index on public.merchants (town_id, status);
create index on public.merchants (owner_user_id);

create table public.listings (
  id                   uuid primary key default gen_random_uuid(),
  merchant_id          uuid not null unique references public.merchants(id) on delete cascade,
  town_id              uuid not null references public.towns(id) on delete restrict,
  description          text,
  tagline              text,
  hours_jsonb          jsonb not null default '{}'::jsonb,
  address_jsonb        jsonb not null default '{}'::jsonb,
  geo_lat              numeric(9,6),
  geo_lng              numeric(9,6),
  hero_image_url       text,
  gallery_jsonb        jsonb not null default '[]'::jsonb,
  merchant_name_cached text,   -- denormalized from merchants.name; maintained by trigger
  -- GloriaFood widget IDs only, never raw HTML — eliminates XSS via merchant input.
  gloriafood_cuid      text,
  gloriafood_ruid      text,
  tags                 text[] not null default '{}',
  tier                 text not null default 'listing',
  search_vector        tsvector generated always as (
    setweight(to_tsvector('english', coalesce(merchant_name_cached, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(tagline, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'C')
  ) stored,
  published            boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint gf_cuid_format check (gloriafood_cuid is null or gloriafood_cuid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint gf_ruid_format check (gloriafood_ruid is null or gloriafood_ruid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
);
create index on public.listings (town_id, published);
create index on public.listings using gin (search_vector);
create index on public.listings using gin (tags);

insert into public.towns (slug, domain, name) values
  ('weymouth', 'weymouth.localhost', 'Weymouth'),
  ('portland', 'portland.localhost', 'Portland');

alter table public.towns enable row level security;
alter table public.merchants enable row level security;
alter table public.listings enable row level security;

create policy "towns: public read"            on public.towns     for select using (true);
create policy "merchants: public read active" on public.merchants for select using (status = 'active');
create policy "merchants: owner read all"     on public.merchants for select using (owner_user_id = auth.uid());
create policy "merchants: owner update own"   on public.merchants for update using (owner_user_id = auth.uid());

create policy "listings: public read published" on public.listings for select using (
  published = true
  and exists (select 1 from public.merchants m where m.id = merchant_id and m.status = 'active')
);
create policy "listings: owner read own"   on public.listings for select using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid())
);
create policy "listings: owner update own" on public.listings for update using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid())
);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger merchants_touch before update on public.merchants
  for each row execute function public.touch_updated_at();
create trigger listings_touch before update on public.listings
  for each row execute function public.touch_updated_at();

-- Keep listings.merchant_name_cached in sync with merchants.name.
-- Two paths: when a listing is inserted/relinked, and when a merchant is renamed.

create or replace function public.sync_listing_merchant_name() returns trigger language plpgsql as $$
begin
  new.merchant_name_cached := (select name from public.merchants where id = new.merchant_id);
  return new;
end;
$$;

create trigger listings_sync_name_ins before insert on public.listings
  for each row execute function public.sync_listing_merchant_name();

create trigger listings_sync_name_upd before update of merchant_id on public.listings
  for each row execute function public.sync_listing_merchant_name();

create or replace function public.sync_listings_on_merchant_rename() returns trigger language plpgsql as $$
begin
  if new.name is distinct from old.name then
    update public.listings set merchant_name_cached = new.name where merchant_id = new.id;
  end if;
  return new;
end;
$$;

create trigger merchants_rename_propagate after update of name on public.merchants
  for each row execute function public.sync_listings_on_merchant_rename();
