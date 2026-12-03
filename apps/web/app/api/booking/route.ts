// /api/booking -- POST endpoint that records a pending table booking.
//
// Called by the book_table agent tool (apps/web/lib/tools/book-table.ts).
// Validates input with Zod, inserts into public.bookings via the
// service-role client, returns { ok, booking_id, status, idempotent }.
//
// Email notification to the merchant is OUT OF SCOPE for Phase 5 (TODO
// below). For sprint v1 we surface the pending booking row; merchant
// portal + email pipeline are follow-up work.
//
// nodejs runtime -- bookings is a Supabase write, no streaming, no edge
// constraints, and the service-role client is already wired for nodejs.
//
// Refs:
//   docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4 (book_table)
//   docs/superpowers/plans/2026-05-28-localgpt-phase-5.md Task 2

import { z } from "zod";
import { Ratelimit } from "@upstash/ratelimit";
import { supabaseService } from "@/lib/supabase/server";
import { redis } from "@/lib/cache";

export const runtime = "nodejs";

// Dedicated per-IP booking limiter. It MUST keep its own Redis key prefix
// (rl:booking) so booking attempts never share a budget with the /api/ask
// limiter (rl:hour / rl:day) -- a separate, tighter budget (5 per hour) because
// each booking is a write that (once email ships) can mail-bomb a merchant.
const bookingLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "1 h"),
  prefix: "rl:booking",
});

async function checkBookingRateLimit(
  ip: string,
): Promise<{ ok: boolean; reason?: string }> {
  const r = await bookingLimiter.limit(ip);
  return r.success ? { ok: true } : { ok: false, reason: "rate_limit_booking" };
}

// Retry-After hint for the 429 response. The dedicated booking limiter's
// window is hourly (bookingLimiter above), so we tell abusive callers to back
// off for roughly that long rather than hammer the endpoint.
const RATE_LIMIT_RETRY_AFTER_SECONDS = 3600;

// Derive the client IP from the standard forwarded header. x-forwarded-for
// is a comma-separated list (client, proxy1, proxy2, ...); the first hop is
// the originating client. Falls back to a sentinel so the limiter still keys
// on *something* rather than throwing. Mirrors lib clientIp in /api/ask.
function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
}

const bookingSchema = z.object({
  merchant_id: z.string().uuid(),
  party_size: z.number().int().min(1).max(20),
  requested_for: z
    .string()
    .datetime({ offset: true })
    .describe("ISO timestamp with offset (e.g. 2026-06-01T19:30:00Z)")
    .refine(
      (iso) => {
        const t = new Date(iso).getTime();
        const now = Date.now();
        return t > now && t < now + 90 * 24 * 60 * 60 * 1000;
      },
      "requested_for must be in the next 90 days",
    ),
  contact_name: z.string().min(1).max(120),
  contact_email: z.string().email(),
  notes: z.string().max(500).optional(),
});

export async function POST(req: Request): Promise<Response> {
  // SEC (WS4 M1): this endpoint is publicly POST-able and writes via the
  // RLS-bypassing service-role client, so it must self-protect. Per-IP rate
  // limit FIRST -- before parsing/DB work -- so an anonymous attacker cannot
  // spam bookings / exhaust resources / (once email ships) mail-bomb a
  // merchant. The try/catch below fails OPEN on a Redis outage (returns ok), so
  // a definite ok:false here means the IP genuinely tripped a window: 429 +
  // Retry-After.
  const ip = clientIp(req);
  let rate: Awaited<ReturnType<typeof checkBookingRateLimit>> = { ok: true };
  try {
    rate = await checkBookingRateLimit(ip);
  } catch {
    rate = { ok: true };
  }
  if (!rate.ok) {
    return Response.json(
      { error: rate.reason ?? "rate_limited" },
      {
        status: 429,
        headers: { "Retry-After": String(RATE_LIMIT_RETRY_AFTER_SECONDS) },
      },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: "invalid_json" },
      { status: 400 },
    );
  }

  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid", details: parsed.error.errors },
      { status: 400 },
    );
  }

  const sb = supabaseService();

  // SEC (WS4 M1): merchant_id is caller-supplied (Zod validates shape only).
  // Before the service-role insert, confirm the merchant exists AND is
  // 'active'. A cheap single-row lookup blocks bookings against unknown
  // merchants (resource exhaustion / arbitrary-FK writes) and against
  // pending/paused/cancelled merchants (which must not take new bookings).
  // 404 when not found, 400 when found-but-inactive. No insert either way.
  const { data: merchant, error: merchantErr } = await sb
    .from("merchants")
    .select("id, status")
    .eq("id", parsed.data.merchant_id)
    .single();
  if (merchantErr || !merchant) {
    return Response.json({ error: "merchant_not_found" }, { status: 404 });
  }
  if (merchant.status !== "active") {
    return Response.json(
      { error: "merchant_not_active" },
      { status: 400 },
    );
  }

  // Phase 7 Task 4 (remediated): idempotency via plain INSERT + catch
  // unique_violation. Migration 0009 creates a PARTIAL unique index on
  // (merchant_id, contact_email, requested_for) WHERE status IN
  // ('pending','confirmed'). PostgREST's .upsert(... onConflict ...)
  // translates to `INSERT ... ON CONFLICT (cols) DO UPDATE` with no
  // WHERE predicate, which Postgres rejects with 42P10 against a
  // partial index. So we issue a plain insert and treat the 23505
  // unique_violation as an idempotent success path: re-select the
  // existing row (must still be in pending|confirmed -- the partial
  // index does not constrain rows that have already moved to
  // cancelled/declined, so a fresh insert there is legitimately a new
  // booking and would succeed above). Refs: reviewer notes,
  // postgrest-js .upsert docs, Postgres ON CONFLICT semantics.
  const { data, error } = await sb
    .from("bookings")
    .insert({
      merchant_id: parsed.data.merchant_id,
      party_size: parsed.data.party_size,
      requested_for: parsed.data.requested_for,
      contact_name: parsed.data.contact_name,
      contact_email: parsed.data.contact_email,
      notes: parsed.data.notes ?? null,
      status: "pending",
      source: "localgpt",
    })
    .select("id, status")
    .single();

  if (error) {
    if (error.code === "23505") {
      // Same merchant + email + requested_for slot already has a
      // pending or confirmed row. Re-read it and return the existing
      // booking id so the agent surfaces "you already have a booking"
      // rather than lying about a fresh insert.
      const { data: existing, error: selectErr } = await sb
        .from("bookings")
        .select("id, status")
        .eq("merchant_id", parsed.data.merchant_id)
        .eq("contact_email", parsed.data.contact_email)
        .eq("requested_for", parsed.data.requested_for)
        .in("status", ["pending", "confirmed"])
        .single();
      if (selectErr || !existing) {
        // Race: the partial-index visibility saw a conflicting row,
        // but between that check and our SELECT it was moved out of
        // pending|confirmed (e.g. cancelled). Honest 5xx so the
        // agent tool can prompt a retry rather than fabricate
        // success.
        return Response.json(
          { error: "booking conflict, retry" },
          { status: 503 },
        );
      }
      return Response.json({
        ok: true,
        booking_id: existing.id,
        status: existing.status,
        idempotent: true,
      });
    }
    return Response.json(
      { error: error.message ?? "db write failed" },
      { status: 500 },
    );
  }

  if (!data) {
    return Response.json(
      { error: "unknown_db_error" },
      { status: 500 },
    );
  }

  // TODO sprint-followup: email merchant + confirmation to contact_email.
  // Out of scope for Phase 5; merchant-portal work delivers the inbox UX.

  return Response.json({
    ok: true,
    booking_id: data.id,
    status: data.status,
    idempotent: false,
  });
}
