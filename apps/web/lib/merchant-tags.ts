// apps/web/lib/merchant-tags.ts
//
// Canonical merchant tag vocabulary. Single source of truth -- imported
// by:
//   - apps/web/lib/tools/query-merchants.ts (tool description)
//   - (future) apps/web/sanity/schema/merchant.ts (CMS tag picker)
//   - (future) apps/web/app/(town)/browse/page.tsx (filter UI)
//
// Add new tags here AND in the merchants schema enum (or its FK table)
// in lockstep. Eval grader cite tags by these literal slugs.

export const MERCHANT_TAGS = [
  "dog-friendly",
  "sea-view",
  "family-friendly",
  "gluten-free",
  "vegan",
  "late-night",
  // Phase 7 Task 6: closes the info-006 eval-task schema gap surfaced
  // by the Phase 6 subagent. Note: tag vocabulary is APP-SIDE only --
  // merchants.tags is text[]/jsonb on the DB side, no enum and no
  // CHECK constraint, so adding a new tag here does NOT require a
  // database migration. If a future hardening pass ever introduces a
  // CHECK constraint on merchants.tags (column allow-list), gate any
  // new tag here on adding it to that allow-list in the same change.
  "wheelchair-accessible",
] as const;

export type MerchantTag = (typeof MERCHANT_TAGS)[number];

// Human-readable list for prompt interpolation. Comma-separated.
export const MERCHANT_TAG_LIST = MERCHANT_TAGS.join(", ");
