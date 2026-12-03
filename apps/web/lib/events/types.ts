// Normalized shape every source adapter emits. The poller dedupes and upserts
// these into the public.events table (migration 0015).

export type EventSource =
  | "weymouth-town-council"
  | "nothe-fort"
  | "weymouth-pavilion"
  | "recurring-seed";

export interface NormalizedEvent {
  title: string;
  // Stable, URL-safe id used for dedupe + DB upsert (unique per townSlug).
  slug: string;
  townSlug: string;
  // ISO 8601 timestamps. startAt is always present; endAt is optional.
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  venue: string | null;
  description: string | null;
  imageUrl: string | null;
  category: string | null;
  cost: string | null;
  source: EventSource;
  sourceUrl: string | null;
}
