import { afterEach, describe, expect, it, vi } from "vitest";
import { geocodePostcode } from "./postcode";

afterEach(() => vi.restoreAllMocks());

describe("geocodePostcode (postcodes.io)", () => {
  it("parses a found postcode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: 200,
              result: {
                latitude: 50.61,
                longitude: -2.45,
                outcode: "DT4",
                admin_district: "Dorset",
              },
            }),
            { status: 200 },
          ),
      ),
    );
    const r = await geocodePostcode("dt4 8ta");
    expect(r).toEqual({
      ok: true,
      lat: 50.61,
      lng: -2.45,
      outcode: "DT4",
      admin_district: "Dorset",
    });
  });

  it("returns reason:not_found on a clean 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(JSON.stringify({ status: 404 }), { status: 404 }),
      ),
    );
    const r = await geocodePostcode("zz1 1zz");
    expect(r).toEqual({ ok: false, reason: "not_found" });
  });

  it("returns reason:unavailable when the network throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const r = await geocodePostcode("dt4 8ta");
    expect(r).toEqual({ ok: false, reason: "unavailable" });
  });

  it("returns reason:unavailable on a 5xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("oops", { status: 503 })),
    );
    const r = await geocodePostcode("dt4 8ta");
    expect(r).toEqual({ ok: false, reason: "unavailable" });
  });

  it("returns reason:unavailable when the body fails to parse", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 200 })),
    );
    const r = await geocodePostcode("dt4 8ta");
    expect(r).toEqual({ ok: false, reason: "unavailable" });
  });

  it("returns reason:not_found when a 200 carries no usable result", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: 200, result: null }), {
            status: 200,
          }),
      ),
    );
    const r = await geocodePostcode("dt4 8ta");
    expect(r).toEqual({ ok: false, reason: "not_found" });
  });
});
