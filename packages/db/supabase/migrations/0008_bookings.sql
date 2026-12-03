-- LocalGPT Phase 5: bookings table for the book_table tool.
--
-- A booking is a pending reservation request submitted via /api/booking
-- (called by the book_table agent tool). Status transitions:
--   pending   - initial state (set by /api/booking)
--   confirmed - merchant accepted (merchant-portal action; future work)
--   declined  - merchant rejected
--   expired   - aged out unconfirmed
--
-- RLS: service-key writes; merchant owners can read their own merchant's
-- bookings. The plan referenced merchants.owner_id but the actual column
-- is owner_user_id (see 0001 + same pattern on menus, items, subscriptions).
--
-- Refs: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4 (book_table),
--       docs/superpowers/plans/2026-05-28-localgpt-phase-5.md Task 1.

create table public.bookings (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.merchants(id),
  party_size    int  not null check (party_size between 1 and 20),
  requested_for timestamptz not null,
  contact_name  text not null,
  contact_email text not null,
  notes         text,
  status        text not null default 'pending'
                check (status in ('pending','confirmed','declined','expired')),
  source        text not null default 'localgpt',
  created_at    timestamptz not null default now()
);

create index bookings_merchant_id_idx on public.bookings (merchant_id);
create index bookings_status_idx      on public.bookings (status);

alter table public.bookings enable row level security;

-- Merchant owners can SELECT bookings for merchants they own. Writes are
-- service-role-only (no INSERT/UPDATE policy) -- /api/booking is the sole
-- writer and runs under the service role. Same pattern as menus/items/
-- subscriptions in 0001-0003.
create policy bookings_owner_read on public.bookings
  for select to authenticated
  using (
    exists (
      select 1
      from public.merchants m
      where m.id = bookings.merchant_id
        and m.owner_user_id = auth.uid()
    )
  );
