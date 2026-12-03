create table public.menus (
  id             uuid primary key default gen_random_uuid(),
  merchant_id    uuid not null references public.merchants(id) on delete cascade,
  name           text not null default 'Main Menu',
  active         boolean not null default true,
  active_windows jsonb not null default '{}'::jsonb,
  position       integer not null default 0,
  created_at     timestamptz not null default now()
);
create index on public.menus (merchant_id, active);

create table public.items (
  id                 uuid primary key default gen_random_uuid(),
  menu_id            uuid not null references public.menus(id) on delete cascade,
  merchant_id        uuid not null references public.merchants(id) on delete cascade,
  name               text not null,
  description        text,
  price_cents        integer not null check (price_cents >= 0),
  image_url          text,
  is_food            boolean not null default true,
  requires_age_check boolean not null default false,
  allergens_jsonb    jsonb not null default '{}'::jsonb,
  availability_jsonb jsonb not null default '{}'::jsonb,
  available          boolean not null default true,
  position           integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint food_items_have_allergens
    check (is_food = false or allergens_jsonb ? 'reviewed')
);
create index on public.items (menu_id, available);
create trigger items_touch before update on public.items for each row execute function public.touch_updated_at();

create table public.modifiers (
  id                uuid primary key default gen_random_uuid(),
  item_id           uuid not null references public.items(id) on delete cascade,
  name              text not null,
  price_delta_cents integer not null default 0,
  required          boolean not null default false,
  max_select        integer not null default 1,
  position          integer not null default 0
);
create index on public.modifiers (item_id);

alter table public.menus enable row level security;
alter table public.items enable row level security;
alter table public.modifiers enable row level security;

create policy "menus: public read active" on public.menus for select using (active = true);
create policy "menus: owner all" on public.menus for all using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid())
);
create policy "items: public read available" on public.items for select using (
  available = true and exists (select 1 from public.menus mn where mn.id = menu_id and mn.active = true)
);
create policy "items: owner all" on public.items for all using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid())
);
create policy "modifiers: public read" on public.modifiers for select using (true);
create policy "modifiers: owner all" on public.modifiers for all using (
  exists (
    select 1 from public.items i join public.merchants m on m.id = i.merchant_id
    where i.id = item_id and m.owner_user_id = auth.uid()
  )
);
