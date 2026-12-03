// Shared normalization helpers for the events poller: slugify, HTML cleanup,
// ISO coercion (Europe/London), and dedupe across sources.

import type { EventSource, NormalizedEvent } from "./types";

// Richest-source-wins ordering for dedupe. Index 0 = most authoritative.
const SOURCE_RANK: Record<EventSource, number> = {
  "weymouth-town-council": 0,
  "nothe-fort": 1,
  "weymouth-pavilion": 2,
  "recurring-seed": 3,
};

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    // strip combining marks (accents) left by NFKD
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// Stable slug for an event = slugified title + date suffix. The title is capped
// at 66 chars BEFORE the suffix is appended so the date always survives (a bare
// `slugify(`${title}-${date}`).slice(0, 80)` could truncate the date off two
// distinct long-titled events on consecutive days into the same slug).
export function eventSlug(title: string, dayKey: string): string {
  const t = slugify(title).slice(0, 66).replace(/-+$/, "");
  return `${t}-${dayKey}`;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201d",
  ldquo: "\u201c",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  pound: "\u00a3",
};

// Decode HTML entities (named + numeric, decimal & hex). Run twice by the
// caller when a source double-encodes (e.g. "&amp;#38;").
export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isFinite(code)) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
      return whole;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? whole;
  });
}

// Strip HTML tags + decode entities and collapse whitespace. Returns null for
// empty results so the DB stores null.
//
// Order matters: some sources (the WTC Tribe API) deliver descriptions whose
// tags are ENTITY-ENCODED ("&lt;h2&gt;..."). If we stripped tags first and
// decoded after, those encoded tags would decode into literal "<h2>" text that
// then survives into the output. So we decode FIRST (twice, for double-encoded
// payloads), THEN strip tags, then decode any entities left in the text, then
// strip again to catch tags revealed by that second decode. A trailing,
// unclosed tag (source truncated mid-element) is dropped explicitly.
export function stripHtml(input: string | null | undefined): string | null {
  if (!input) return null;
  let out = decodeEntities(decodeEntities(input));
  out = out.replace(/<[^>]*>/g, " ");
  out = decodeEntities(out);
  out = out.replace(/<[^>]*>/g, " ");
  out = out.replace(/<[^>]*$/g, " "); // dangling unclosed tag at the end
  out = out.replace(/\s+/g, " ").trim();
  return out.length > 0 ? out : null;
}

// Coerce a source date string to an ISO 8601 instant. Source values from the
// WTC Tribe API and JSON-LD already carry an offset / are local wall-clock; a
// bare "YYYY-MM-DD HH:MM:SS" with no zone is read as Europe/London.
export function toIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;

  // Already has a timezone designator (Z or +HH:MM / -HH:MM)?
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // "YYYY-MM-DD" or "YYYY-MM-DD HH:MM[:SS]" with no zone -> treat as London.
  const m = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (m) {
    const [, y, mo, d, hh = "00", mm = "00", ss = "00"] = m;
    return londonWallClockToIso(
      Number(y),
      Number(mo),
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss),
    );
  }

  // Last resort: let Date try. May assume host TZ, but better than dropping.
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Build an ISO instant for a Europe/London wall-clock time, accounting for
// BST (+01:00) vs GMT (+00:00) without any external tz library. We compute the
// offset Europe/London applies on that date via Intl and subtract it.
export function londonWallClockToIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): string {
  // Guess the instant as if the wall-clock were UTC, then correct by the
  // London offset that actually applies at that instant.
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMin = londonOffsetMinutes(new Date(asUtc));
  return new Date(asUtc - offsetMin * 60_000).toISOString();
}

// Minutes that Europe/London is AHEAD of UTC at the given instant (0 or 60).
function londonOffsetMinutes(at: Date): number {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    timeZoneName: "shortOffset",
  });
  const part = fmt
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  if (!part) return 0;
  // e.g. "GMT", "GMT+1", "UTC+1"
  const m = part.match(/([+-]\d{1,2})(?::?(\d{2}))?/);
  if (!m) return 0;
  const h = Number(m[1]);
  const mm = m[2] ? Number(m[2]) : 0;
  return h * 60 + (h < 0 ? -mm : mm);
}

const LONDON_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD of the instant in Europe/London. */
export function londonDayKey(d: Date): string {
  return LONDON_DAY_FMT.format(d); // en-CA gives YYYY-MM-DD
}

/** UTC ISO bounds of a Europe/London calendar day (YYYY-MM-DD). */
export function londonDayBounds(day: string): { fromIso: string; toIso: string } {
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  const fromIso = londonWallClockToIso(y, mo, d, 0, 0);
  const toMs = new Date(londonWallClockToIso(y, mo, d, 23, 59)).getTime() + 59_999;
  return { fromIso, toIso: new Date(toMs).toISOString() };
}

// Dedup key: same titled event on the same calendar day in the same town
// collapses to one row. townSlug is part of the key so a same-named event in
// Weymouth and Portland on the same day is not collapsed into one.
export function dedupeKey(ev: NormalizedEvent): string {
  return `${ev.townSlug}|${slugify(ev.title)}|${ev.startAt.slice(0, 10)}`;
}

// Merge events from all sources, keeping the richest (lowest-rank) source for
// any colliding key. Within a source, the first seen wins.
export function dedupe(events: NormalizedEvent[]): NormalizedEvent[] {
  const byKey = new Map<string, NormalizedEvent>();
  for (const ev of events) {
    const key = dedupeKey(ev);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, ev);
      continue;
    }
    // Prefer the richer source; on a tie keep the existing one.
    if (SOURCE_RANK[ev.source] < SOURCE_RANK[existing.source]) {
      byKey.set(key, ev);
    }
  }
  return [...byKey.values()];
}
