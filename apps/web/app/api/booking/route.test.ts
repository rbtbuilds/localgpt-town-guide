import { describe, expect, it, vi, beforeEach } from "vitest";

// The dedicated booking limiter (own prefix rl:booking, 5/h) is mocked so the
// test controls the allow/deny decision deterministically (no Redis, no clock).
// Default = allow (success: true).
const limitSpy = vi.fn().mockResolvedValue({ success: true });
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: Object.assign(
    class {
      limit(...args: unknown[]) {
        return limitSpy(...args);
      }
    },
    { slidingWindow: () => ({}) },
  ),
}));
// The limiter constructor pulls in redis from cache; stub it so importing the
// route does not touch the real Upstash client.
vi.mock("@/lib/cache", () => ({ redis: {} }));

// Module-scoped spies so the test can inspect every write/read. The booking
// route reads merchants (existence + status) then inserts into bookings.
const bookingInsertSpy = vi.fn();
// merchantLookup resolves the { data, error } for the merchant existence check.
const merchantLookupSpy = vi.fn();

vi.mock("@/lib/supabase/server", () => {
  return {
    supabaseService: () => ({
      from: (table: string) => {
        if (table === "merchants") {
          return {
            select: () => ({
              eq: () => ({
                single: () => merchantLookupSpy(),
              }),
            }),
          };
        }
        // bookings: .insert(row).select(cols).single()
        return {
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: () => bookingInsertSpy(row),
            }),
          }),
          // 23505 re-read path: .select().eq().eq().eq().in().single()
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  in: () => ({
                    single: () =>
                      Promise.resolve({
                        data: { id: "existing-id", status: "pending" },
                        error: null,
                      }),
                  }),
                }),
              }),
            }),
          }),
        };
      },
    }),
  };
});

const ACTIVE_MERCHANT = "00000000-0000-0000-0000-000000000001";

// requested_for must fall in the route's [now, now+90d] window, so derive it
// from the current clock rather than hardcoding a date that goes stale.
const SOON = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    merchant_id: ACTIVE_MERCHANT,
    party_size: 2,
    requested_for: SOON,
    contact_name: "Ada Lovelace",
    contact_email: "ada@example.com",
    ...overrides,
  };
}

function postReq(body: unknown, ip = "203.0.113.7") {
  return new Request("http://x/api/booking", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  limitSpy.mockReset();
  limitSpy.mockResolvedValue({ success: true });
  bookingInsertSpy.mockReset();
  merchantLookupSpy.mockReset();
  // Default: merchant exists and is active.
  merchantLookupSpy.mockResolvedValue({
    data: { id: ACTIVE_MERCHANT, status: "active" },
    error: null,
  });
  bookingInsertSpy.mockResolvedValue({
    data: { id: "new-booking-id", status: "pending" },
    error: null,
  });
});

describe("POST /api/booking", () => {
  it("(a) rejects an unknown merchant_id and does NOT insert", async () => {
    merchantLookupSpy.mockResolvedValueOnce({ data: null, error: null });
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody()));
    expect(res.status).toBe(404);
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });

  it("(a) rejects an inactive (non-active) merchant and does NOT insert", async () => {
    merchantLookupSpy.mockResolvedValueOnce({
      data: { id: ACTIVE_MERCHANT, status: "paused" },
      error: null,
    });
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody()));
    expect([400, 404]).toContain(res.status);
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });

  it("(b) returns 429 with Retry-After when the rate limit is exceeded, and does NOT insert", async () => {
    limitSpy.mockResolvedValueOnce({ success: false });
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody()));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(merchantLookupSpy).not.toHaveBeenCalled();
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });

  it("(c) inserts for a valid, active merchant within the rate limit", async () => {
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody()));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; booking_id: string };
    expect(json.ok).toBe(true);
    expect(json.booking_id).toBe("new-booking-id");
    expect(bookingInsertSpy).toHaveBeenCalledTimes(1);
  });

  it("still 400s on a schema-invalid body before any DB work", async () => {
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody({ party_size: 0 })));
    expect(res.status).toBe(400);
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });

  it("400s on a requested_for in the past and does NOT insert", async () => {
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody({ requested_for: "1970-01-01T19:30:00Z" })));
    expect(res.status).toBe(400);
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });

  it("400s on a requested_for more than 90 days out and does NOT insert", async () => {
    const farFuture = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000).toISOString();
    const { POST } = await import("./route");
    const res = await POST(postReq(validBody({ requested_for: farFuture })));
    expect(res.status).toBe(400);
    expect(bookingInsertSpy).not.toHaveBeenCalled();
  });
});
