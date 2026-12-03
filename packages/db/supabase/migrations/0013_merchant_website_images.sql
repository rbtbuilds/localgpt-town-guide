-- 0013: merchant website + card image fields.
--
-- Additive + non-destructive: three nullable columns on merchants so the
-- finished business card has a stable home for the merchant's web presence and
-- imagery. Each is nullable (gallery defaults to an empty array) so the
-- migration never rewrites existing rows and never blocks an insert that omits
-- them. The ingest merge (mergeStagedRecord) maps raw.website -> website_url and
-- PROMOTES scraped imagery onto these columns under the serve-from-source policy
-- (owner directive): the scraped hero_image_url + gallery are rendered straight
-- from the source URL, filled ONLY when the merchant has no curated image yet
-- (curated-field protection -- a merchant-set image is never clobbered) and only
-- after passing the http(s)-only URL allowlist. Rehosting onto our own infra is
-- deferred until the business is claimed.
--
-- Naming: website_url + hero_image_url match the existing listings convention.
-- gallery is jsonb default '[]' (an array of image objects/urls) -- the card
-- reads it as a list. listings.gallery_jsonb is the curated per-listing gallery;
-- merchants.gallery is the card-level gallery, kept distinct on purpose.
alter table public.merchants
  add column if not exists website_url    text,
  add column if not exists hero_image_url text,
  add column if not exists gallery        jsonb not null default '[]'::jsonb;

comment on column public.merchants.website_url is
  'Merchant public website (mapped from harvest raw.website by the ingest merge).';
comment on column public.merchants.hero_image_url is
  'Hero image for the business card, served from source. Promoted from a scrape by the ingest merge ONLY when empty (curated-field protected); http(s)-only.';
comment on column public.merchants.gallery is
  'Card gallery images (jsonb array), served from source. Defaults to []. Promoted from a scrape by the ingest merge ONLY when empty (curated-field protected); http(s)-only.';
