-- LocalGPT Phase 7 Task 4: bookings idempotency.
--
-- Two booking writes with the same (merchant_id, contact_email,
-- requested_for) are the same booking. The Phase 5 agent loop CAN retry
-- the book_table tool on transient failure (network blip, /api/booking
-- 500, etc.), and without this guard a single user-intended booking
-- produces multiple `pending` rows in public.bookings -- duplicate
-- merchant inbox entries, awkward confirmations, telemetry noise.
--
-- Partial unique index: only enforces the constraint while the row is
-- still actionable (pending or confirmed). A user can re-book the same
-- slot later if the prior booking was declined or expired -- the index
-- ignores those statuses so the retry path stays open.
--
-- Phase 7 deferred-runs: APPLYING this migration is user action (same
-- blank-keys discipline as 0005/0008). See state.json.deferred_runs.
--
-- Refs:
--   docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4 (book_table)
--   docs/superpowers/plans/2026-05-28-localgpt-phase-7.md Task 4

create unique index if not exists bookings_idempotency_uq
  on public.bookings (merchant_id, contact_email, requested_for)
  where status in ('pending', 'confirmed');
