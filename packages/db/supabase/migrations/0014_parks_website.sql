-- 0014: holiday-park official website link.
--
-- Additive + non-destructive: one nullable column on public.parks so each
-- holiday park can carry the URL of its OWN official site. The /parks pages
-- render a prominent outbound "Visit official site" button from this value,
-- mirroring the merchant website-redirect pattern (the directory diverts the
-- visitor to the park's real booking site). Nullable so the migration never
-- rewrites existing rows and never blocks an insert that omits it; a park with
-- no website_url simply renders no divert button (graceful empty).
--
-- Naming: website_url matches the existing merchants/listings convention
-- (migration 0013). The value is rendered through the same render-side
-- http(s)-only scheme allowlist (safeHttpUrl in apps/web) so a javascript:/
-- data:/ vbscript: URI can never reach the DOM href.
alter table public.parks
  add column if not exists website_url text;

comment on column public.parks.website_url is
  'Park public/official website. Rendered as an outbound divert button via the http(s)-only allowlist (safeHttpUrl); nullable.';
