import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/geo/postcode");
vi.mock("@/lib/supabase/server", () => ({ supabaseService: vi.fn() }));

import { geocodePostcode } from "@/lib/geo/postcode";
import { supabaseService } from "@/lib/supabase/server";
import {
  findNearbyMerchantsTool,
  matchesTrade,
  rankNearby,
  type NearbyCandidate,
} from "./nearby-merchants";

afterEach(() => vi.clearAllMocks());

// Minimal chainable Supabase stub: builder methods return the same object; the
// terminal .limit() resolves to a PostgREST { data, error } shape.
function sbReturning(data: unknown): unknown {
  const c: Record<string, (...args: unknown[]) => unknown> = {};
  for (const m of ["from", "select", "eq", "not", "textSearch"]) c[m] = () => c;
  c.limit = () => Promise.resolve({ data, error: null });
  return c;
}

interface RunOut {
  in_area?: boolean;
  error?: string;
  results?: { name: string; source_id: string; distance_km: number }[];
}

const CANDS: NearbyCandidate[] = [
  { slug: "far", name: "Far Plumber", phone: "1", website: null, lat: 50.7, lng: -2.45 },
  { slug: "near", name: "Near Plumber", phone: "2", website: "http://x", lat: 50.612, lng: -2.451 },
];

describe("rankNearby (pure)", () => {
  it("sorts ascending by distance and shapes the output", () => {
    const r = rankNearby(CANDS, 50.61, -2.45, 5);
    expect(r.map((x) => x.name)).toEqual(["Near Plumber", "Far Plumber"]);
    expect(r[0]!.source_id).toBe("merchant:near");
    expect(r[0]!.distance_km).toBeLessThan(r[1]!.distance_km);
  });

  it("respects the limit", () => {
    expect(rankNearby(CANDS, 50.61, -2.45, 1)).toHaveLength(1);
  });
});

describe("matchesTrade (forgiving prefix match)", () => {
  it("matches the trade noun in a multi-word phrase, ignoring filler", () => {
    expect(matchesTrade("near plumber weymouth services", "emergency plumber near me")).toBe(true);
  });
  it("bridges the plumb/plumber/plumbing family (prefix)", () => {
    expect(matchesTrade("porter plumbing and heating services", "plumber")).toBe(true);
    expect(matchesTrade("tgm electrical services", "electrician")).toBe(true);
  });
  it("does not match an unrelated business", () => {
    expect(matchesTrade("the seaside cafe restaurant", "plumber")).toBe(false);
  });
});

describe("find_nearby_merchants tool.run", () => {
  it("returns in_area:false for an out-of-coverage postcode (DT6 Bridport)", async () => {
    vi.mocked(geocodePostcode).mockResolvedValue({
      ok: true, lat: 50.73, lng: -2.76, outcode: "DT6", admin_district: "Dorset",
    });
    const out = JSON.parse(
      await findNearbyMerchantsTool.run({ search: "plumber", postcode: "DT6 3AA", limit: 5 }),
    ) as RunOut;
    expect(out.in_area).toBe(false);
  });

  it("returns postcode_not_recognised when the postcode is not found", async () => {
    vi.mocked(geocodePostcode).mockResolvedValue({ ok: false, reason: "not_found" });
    const out = JSON.parse(
      await findNearbyMerchantsTool.run({ search: "plumber", postcode: "zz1 1zz", limit: 5 }),
    ) as RunOut;
    expect(out.error).toBe("postcode_not_recognised");
    expect(out.in_area).toBeUndefined();
  });

  it("returns geocode_unavailable when the geocoder is down (outage)", async () => {
    vi.mocked(geocodePostcode).mockResolvedValue({ ok: false, reason: "unavailable" });
    const out = JSON.parse(
      await findNearbyMerchantsTool.run({ search: "plumber", postcode: "DT4 8TA", limit: 5 }),
    ) as RunOut;
    expect(out.error).toBe("geocode_unavailable");
  });

  it("returns lookup_failed when the merchant query errors (outage), not empty results", async () => {
    vi.mocked(geocodePostcode).mockResolvedValue({
      ok: true, lat: 50.61, lng: -2.45, outcode: "DT4", admin_district: "Dorset",
    });
    const sbErr: Record<string, (...args: unknown[]) => unknown> = {};
    for (const m of ["from", "select", "eq", "not"]) sbErr[m] = () => sbErr;
    sbErr.limit = () => Promise.resolve({ data: null, error: { message: "boom" } });
    vi.mocked(supabaseService).mockReturnValue(
      sbErr as unknown as ReturnType<typeof supabaseService>,
    );
    const out = JSON.parse(
      await findNearbyMerchantsTool.run({ search: "plumber", postcode: "DT4 8TA", limit: 5 }),
    ) as RunOut;
    expect(out.error).toBe("lookup_failed");
  });

  it("ranks matching trades by distance for an in-coverage postcode (DT4)", async () => {
    vi.mocked(geocodePostcode).mockResolvedValue({
      ok: true, lat: 50.61, lng: -2.45, outcode: "DT4", admin_district: "Dorset",
    });
    vi.mocked(supabaseService).mockReturnValue(
      sbReturning([
        { geo_lat: 50.7, geo_lng: -2.45, tagline: null, description: null, tags: null, merchants: { slug: "far", name: "Far Plumbing", category: "services", contact_phone: "1", website_url: null } },
        { geo_lat: 50.612, geo_lng: -2.451, tagline: null, description: null, tags: null, merchants: { slug: "near", name: "Near Plumber", category: "services", contact_phone: "2", website_url: "http://x" } },
        { geo_lat: 50.61, geo_lng: -2.45, tagline: null, description: null, tags: null, merchants: { slug: "cafe", name: "Seaside Cafe", category: "cafe", contact_phone: null, website_url: null } },
      ]) as ReturnType<typeof supabaseService>,
    );
    const out = JSON.parse(
      await findNearbyMerchantsTool.run({ search: "emergency plumber", postcode: "DT4 0AD", limit: 5 }),
    ) as RunOut;
    expect(out.in_area).toBe(true);
    // The cafe is filtered out (no plumb match); the two plumbers rank by distance.
    expect(out.results!.map((r) => r.name)).toEqual(["Near Plumber", "Far Plumbing"]);
  });
});
