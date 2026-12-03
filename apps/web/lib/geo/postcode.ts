// UK postcode geocoder backed by postcodes.io (free, keyless).
//
// Returns the postcode's lat/lng plus the fields the coverage predicate needs
// (outcode, admin_district). The result is DISCRIMINATED so callers can tell a
// genuine "we couldn't find that postcode" (`not_found`) apart from an outage
// where postcodes.io was unreachable / errored (`unavailable`). The two demand
// different user-facing copy: "double-check the postcode" vs "try again
// shortly". Collapsing them (the old `{ found: false }`) made an outage look
// like an unrecognised postcode.

export type GeocodeResult =
  | {
      ok: true;
      lat: number;
      lng: number;
      outcode: string;
      admin_district: string | null;
    }
  | { ok: false; reason: "not_found" | "unavailable" };

interface PostcodesIoResponse {
  status?: number;
  result?: {
    latitude?: number | null;
    longitude?: number | null;
    outcode?: string | null;
    admin_district?: string | null;
  } | null;
}

export async function geocodePostcode(raw: string): Promise<GeocodeResult> {
  const pc = raw.trim().toUpperCase().replace(/\s+/g, " ");
  // An empty / blank input is a bad request, not an outage: the user gave us
  // nothing to look up, so treat it as not_found (ask them to re-check).
  if (!pc) return { ok: false, reason: "not_found" };

  let res: Response;
  try {
    res = await fetch(
      `https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`,
    );
  } catch {
    // Network failure -> the service is unreachable, not a bad postcode.
    return { ok: false, reason: "unavailable" };
  }
  if (!res.ok) {
    // 404 = postcodes.io has no such postcode (genuine not-found). Any other
    // non-2xx (429/5xx/etc.) is an outage on their side.
    if (res.status === 404) return { ok: false, reason: "not_found" };
    return { ok: false, reason: "unavailable" };
  }

  let body: PostcodesIoResponse;
  try {
    body = (await res.json()) as PostcodesIoResponse;
  } catch {
    // A 200 with an unparseable body is a malformed response -> outage.
    return { ok: false, reason: "unavailable" };
  }

  const r = body.result;
  if (
    !r ||
    typeof r.latitude !== "number" ||
    typeof r.longitude !== "number" ||
    !r.outcode
  ) {
    // A clean 200 that simply has no usable coordinates is not-found.
    return { ok: false, reason: "not_found" };
  }

  return {
    ok: true,
    lat: r.latitude,
    lng: r.longitude,
    outcode: r.outcode,
    admin_district: r.admin_district ?? null,
  };
}
