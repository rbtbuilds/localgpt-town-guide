-- LocalGPT Phase 4: sponsor tier on merchants.
--
-- Adds a sponsor_tier enum + nullable column on public.merchants.
-- NULL = not sponsored (default). The match_sponsored_merchants RPC
-- (migration 0007) filters on `where sponsor_tier is not null`.
--
-- Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.9.

do $$ begin
  create type public.sponsor_tier_enum as enum ('bronze','silver','gold','platinum');
exception when duplicate_object then null;
end $$;

alter table public.merchants
  add column if not exists sponsor_tier public.sponsor_tier_enum;

create index if not exists merchants_sponsor_tier_idx
  on public.merchants (sponsor_tier)
  where sponsor_tier is not null;
