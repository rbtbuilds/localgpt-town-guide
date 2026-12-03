-- Migration 0010: Clerk auth re-key
--
-- Moves all owner-scoped RLS off Supabase Auth (auth.uid(), uuid) and onto the
-- Clerk JWT subject claim (auth.jwt() ->> 'sub', text, e.g. "user_xxx"), and
-- retypes merchants.owner_user_id uuid -> text (dropping the auth.users FK).
-- Public-read policies are intentionally left unchanged.
--
-- Inventory re-keyed (9 owner policies / 7 tables): merchants(2), listings(2),
-- subscriptions(1), menus(1), items(1), modifiers(1), bookings(1).
--
-- SAFETY: prod auth.users count = 0 (P5 confirmed 2026-06-01), so the column
-- retype casts zero rows. If owner rows existed with uuid values, the retype is
-- still value-preserving (uuid::text), but rollback would NOT be (see below).
--
-- This migration authorizes NOTHING until Clerk is configured as a Supabase
-- third-party auth provider (precondition P3) so auth.jwt() carries the Clerk
-- token's sub claim. Until then authenticated reads return zero rows by design.
--
-- ============================================================================
-- ROLLBACK (manual; CI migrations are forward-only). Valid ONLY before any
-- Clerk id (non-uuid, e.g. "user_xxx") has been written to owner_user_id -- so
-- validate on the local/staging stack first and apply to prod only while it is
-- still empty. Once a Clerk id is persisted, rollback needs data remediation,
-- not just this DDL.
--
--   -- 1) drop the re-keyed owner policies
--   drop policy if exists "merchants: owner read all"   on public.merchants;
--   drop policy if exists "merchants: owner update own" on public.merchants;
--   drop policy if exists "listings: owner read own"    on public.listings;
--   drop policy if exists "listings: owner update own"  on public.listings;
--   drop policy if exists "subs: owner read"            on public.subscriptions;
--   drop policy if exists "menus: owner all"            on public.menus;
--   drop policy if exists "items: owner all"            on public.items;
--   drop policy if exists "modifiers: owner all"        on public.modifiers;
--   drop policy if exists bookings_owner_read           on public.bookings;
--   -- 2) retype back to uuid (only valid while all values are uuid-shaped)
--   alter table public.merchants
--     alter column owner_user_id type uuid using owner_user_id::uuid;
--   -- 3) re-add the auth.users FK
--   alter table public.merchants
--     add constraint merchants_owner_user_id_fkey
--     foreign key (owner_user_id) references auth.users(id) on delete set null;
--   -- 4) recreate the original auth.uid() policies (verbatim from 0001/0002/0003/0008)
--   create policy "merchants: owner read all"     on public.merchants for select using (owner_user_id = auth.uid());
--   create policy "merchants: owner update own"   on public.merchants for update using (owner_user_id = auth.uid());
--   create policy "listings: owner read own"   on public.listings for select using (
--     exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid()));
--   create policy "listings: owner update own" on public.listings for update using (
--     exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid()));
--   create policy "subs: owner read" on public.subscriptions for select using (
--     exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid()));
--   create policy "menus: owner all" on public.menus for all using (
--     exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid()));
--   create policy "items: owner all" on public.items for all using (
--     exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = auth.uid()));
--   create policy "modifiers: owner all" on public.modifiers for all using (
--     exists (select 1 from public.items i join public.merchants m on m.id = i.merchant_id
--       where i.id = item_id and m.owner_user_id = auth.uid()));
--   create policy bookings_owner_read on public.bookings for select to authenticated using (
--     exists (select 1 from public.merchants m where m.id = bookings.merchant_id and m.owner_user_id = auth.uid()));
-- ============================================================================

-- 1) Drop the 9 owner-scoped policies. They depend on owner_user_id (directly
--    on merchants, via subquery elsewhere), so they must go before the retype.
drop policy if exists "merchants: owner read all"   on public.merchants;
drop policy if exists "merchants: owner update own" on public.merchants;
drop policy if exists "listings: owner read own"    on public.listings;
drop policy if exists "listings: owner update own"  on public.listings;
drop policy if exists "subs: owner read"            on public.subscriptions;
drop policy if exists "menus: owner all"            on public.menus;
drop policy if exists "items: owner all"            on public.items;
drop policy if exists "modifiers: owner all"        on public.modifiers;
drop policy if exists bookings_owner_read           on public.bookings;

-- 2) Drop the auth.users foreign key. Clerk ids are not uuids and do not exist
--    in auth.users, so the FK can no longer hold.
alter table public.merchants drop constraint if exists merchants_owner_user_id_fkey;

-- 3) Retype owner_user_id uuid -> text. The btree index on the column is
--    rebuilt automatically by the type change (verified in Task 1.6).
alter table public.merchants
  alter column owner_user_id type text using owner_user_id::text;

-- 4) Recreate the 9 owner policies, identical in scope (same table, command,
--    exists shape) -- only the predicate changes auth.uid() -> Clerk sub.
create policy "merchants: owner read all"     on public.merchants for select using (owner_user_id = (auth.jwt() ->> 'sub'));
create policy "merchants: owner update own"   on public.merchants for update using (owner_user_id = (auth.jwt() ->> 'sub'));

create policy "listings: owner read own"   on public.listings for select using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = (auth.jwt() ->> 'sub'))
);
create policy "listings: owner update own" on public.listings for update using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = (auth.jwt() ->> 'sub'))
);

create policy "subs: owner read" on public.subscriptions for select using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = (auth.jwt() ->> 'sub'))
);

create policy "menus: owner all" on public.menus for all using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = (auth.jwt() ->> 'sub'))
);
create policy "items: owner all" on public.items for all using (
  exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_user_id = (auth.jwt() ->> 'sub'))
);
create policy "modifiers: owner all" on public.modifiers for all using (
  exists (
    select 1 from public.items i join public.merchants m on m.id = i.merchant_id
    where i.id = item_id and m.owner_user_id = (auth.jwt() ->> 'sub')
  )
);

create policy bookings_owner_read on public.bookings
  for select to authenticated
  using (
    exists (
      select 1
      from public.merchants m
      where m.id = bookings.merchant_id
        and m.owner_user_id = (auth.jwt() ->> 'sub')
    )
  );
