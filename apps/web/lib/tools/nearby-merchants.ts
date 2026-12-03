// find_nearby_merchants tool -- proximity search for "near me" / "nearest"
// requests. Given a trade (search) and the user's postcode, it geocodes the
// postcode (postcodes.io), checks it is inside the coverage area, then ranks
// nearby active businesses by real distance.
//
// Matching note: the directory `category` is coarse (all trades are
// `category='services'`) and Postgres full-text stemming is brittle for trades
// (it stems "plumbing" -> "plumb" but "plumber" -> "plumber", so an FTS AND of
// "emergency plumber" matches nothing). Since only a few dozen businesses carry
// coordinates, we fetch the geo-located set and prefix-match the trade in JS,
// which is forgiving (plumb -> plumber/plumbing) and reliable. This also keeps
// the tool entirely off the Voyage embedding rate limit.
//
// Coverage is config-driven (lib/geo/coverage.ts): phase 1 = Weymouth/Portland,
// widening to all Dorset is a one-line change there with no edits here.

import { z } from "zod";
import { supabaseService } from "@/lib/supabase/server";
import { geocodePostcode } from "@/lib/geo/postcode";
import { isInCoverage, COVERAGE_AREA_NAME } from "@/lib/geo/coverage";
import { haversineKm } from "@/lib/geo/distance";

export const findNearbyInputSchema = z.object({
  search: z
    .string()
    .min(1)
    .describe("the trade or need, e.g. 'plumber', 'locksmith', 'MOT garage'"),
  postcode: z.string().min(1).describe("the user's UK postcode"),
  limit: z.number().int().min(1).max(10).default(5),
});

export type FindNearbyInput = z.infer<typeof findNearbyInputSchema>;

export interface NearbyCandidate {
  slug: string | null;
  name: string;
  phone: string | null;
  website: string | null;
  lat: number;
  lng: number;
}

interface GeoCandidate extends NearbyCandidate {
  text: string; // lowercased name + category + tagline + description + tags
}

export interface NearbyResult {
  source_id: string;
  name: string;
  distance_km: number;
  phone: string | null;
  website: string | null;
}

// Pure ranking core: distance from (userLat,userLng), shaped + rounded + sorted.
export function rankNearby(
  candidates: NearbyCandidate[],
  userLat: number,
  userLng: number,
  limit: number,
): NearbyResult[] {
  return candidates
    .map((c) => ({
      source_id: `merchant:${c.slug ?? c.name}`,
      name: c.name,
      distance_km:
        Math.round(haversineKm(userLat, userLng, c.lat, c.lng) * 10) / 10,
      phone: c.phone,
      website: c.website,
    }))
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, limit);
}

// Words that are not the trade noun -- dropped before matching so "emergency
// plumber near me" matches on "plumber".
const STOP = new Set([
  "a", "an", "the", "near", "me", "my", "i", "need", "find", "for", "in", "at",
  "to", "looking", "please", "local", "best", "good", "emergency", "open", "now",
  "any", "some", "place", "places", "someone",
]);

// Forgiving trade match: a business matches if its searchable text contains a
// short prefix of ANY significant search word. Prefix (<=5 chars) bridges the
// plumb/plumber/plumbing family without depending on stemming.
export function matchesTrade(text: string, search: string): boolean {
  const words = search.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const sig = words.filter((w) => w.length > 1 && !STOP.has(w));
  const terms = sig.length > 0 ? sig : words.filter((w) => w.length > 1);
  if (terms.length === 0) return true;
  const lc = text.toLowerCase();
  return terms.some((w) => lc.includes(w.slice(0, Math.min(w.length, 5))));
}

interface ListingRow {
  geo_lat: number | null;
  geo_lng: number | null;
  tagline: string | null;
  description: string | null;
  tags: string[] | null;
  merchants: {
    slug: string | null;
    name: string;
    category: string | null;
    contact_phone: string | null;
    website_url: string | null;
  } | null;
}

// Returns the candidate rows, or a sentinel so the tool can tell a genuine
// "no businesses with coordinates" (empty array) apart from a Supabase outage
// ("lookup_failed"). An outage must not be reported to the model as "no results
// in the directory".
async function fetchGeoCandidates(): Promise<
  GeoCandidate[] | { error: "lookup_failed" }
> {
  const sb = supabaseService();
  const { data, error } = await sb
    .from("listings")
    .select(
      "geo_lat, geo_lng, tagline, description, tags, merchants!inner(slug, name, category, contact_phone, website_url, status)",
    )
    .eq("merchants.status", "active")
    .not("geo_lat", "is", null)
    .not("geo_lng", "is", null)
    .limit(500);
  if (error) return { error: "lookup_failed" } as const;
  if (!data) return [];
  const rows = data as unknown as ListingRow[];
  return rows
    .filter(
      (r): r is ListingRow & {
        geo_lat: number;
        geo_lng: number;
        merchants: NonNullable<ListingRow["merchants"]>;
      } => r.geo_lat != null && r.geo_lng != null && r.merchants != null,
    )
    .map((r) => {
      const m = r.merchants;
      const text = [
        m.name,
        m.category,
        r.tagline,
        r.description,
        (r.tags ?? []).join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return {
        slug: m.slug,
        name: m.name,
        phone: m.contact_phone,
        website: m.website_url,
        lat: r.geo_lat,
        lng: r.geo_lng,
        text,
      };
    });
}

export const findNearbyMerchantsTool = {
  name: "find_nearby_merchants" as const,
  description:
    "Find local businesses CLOSEST to a user's postcode, ranked by real distance. " +
    "Use this for proximity / 'near me' / 'nearest' / 'closest' requests AFTER you have asked the user for their postcode. " +
    "`search` is the trade or need -- pass the core trade noun where possible (e.g. 'plumber', 'locksmith', 'electrician', 'MOT garage'), not a long phrase. `postcode` is the user's UK postcode. " +
    "Read the JSON result carefully -- the cases are distinct: " +
    `{ in_area: false } means the postcode is outside ${COVERAGE_AREA_NAME}; tell the user you can only help there right now. ` +
    "{ in_area: true, results: [] } (an empty results list) means that trade is not in the directory yet. " +
    '{ error: "postcode_not_recognised" } means the postcode could not be matched; ask the user to double-check it. ' +
    '{ error: "geocode_unavailable" } or { error: "lookup_failed" } mean a service was temporarily down -- do NOT say the trade is missing; apologise and suggest they try again shortly.',
  inputSchema: findNearbyInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      search: {
        type: "string",
        description: "the trade or need, e.g. 'plumber'",
      },
      postcode: { type: "string", description: "the user's UK postcode" },
      limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
    },
    required: ["search", "postcode"],
  },
  async run(input: FindNearbyInput): Promise<string> {
    const geo = await geocodePostcode(input.postcode);
    if (!geo.ok) {
      // Distinguish an outage from an unrecognised postcode so the model can
      // apologise + suggest retry vs ask the user to re-check their postcode.
      if (geo.reason === "unavailable") {
        return JSON.stringify({ error: "geocode_unavailable" });
      }
      return JSON.stringify({ error: "postcode_not_recognised" });
    }
    // In-area check only runs once we have real coordinates (ok: true).
    if (
      !isInCoverage({ outcode: geo.outcode, admin_district: geo.admin_district })
    ) {
      return JSON.stringify({ in_area: false, area: COVERAGE_AREA_NAME });
    }
    const candidates = await fetchGeoCandidates();
    if ("error" in candidates) {
      // Supabase outage -- propagate as an outage signal, NOT an empty result.
      return JSON.stringify({ error: candidates.error });
    }
    const matched = candidates.filter((c) => matchesTrade(c.text, input.search));
    const results = rankNearby(matched, geo.lat, geo.lng, input.limit ?? 5);
    return JSON.stringify({ in_area: true, area: COVERAGE_AREA_NAME, results });
  },
  citedSources(out: string): string[] {
    try {
      const parsed = JSON.parse(out) as { results?: { source_id?: unknown }[] };
      if (!parsed.results) return [];
      return parsed.results
        .map((r) => (typeof r.source_id === "string" ? r.source_id : null))
        .filter((s): s is string => Boolean(s));
    } catch {
      return [];
    }
  },
};
