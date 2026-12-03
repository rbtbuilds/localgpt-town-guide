// book_table tool -- submits a pending reservation to the booking endpoint.
//
// Spec sec.4 (Phase 5): the only transactional tool in v1. Pairs with
// POST /api/booking, which inserts into public.bookings via the service-
// role client. The tool description is the prompt that teaches the agent
// when to call this tool -- it explicitly demands the model ask the user
// for name and email FIRST rather than inventing them, and reserves the
// tool for explicit booking intent (not "what time is dinner?").
//
// Internal call: HTTP POST to LOCALGPT_INTERNAL_BASE + /api/booking, so
// the booking endpoint owns validation + DB insert + (future) merchant
// notification. We keep the agent-facing tool thin so the validation +
// future side-effects (email, calendar push) live in one place.
//
// Soft-fail: HTTP non-2xx returns a human-readable error string the
// agent surfaces to the user; the agent loop continues normally.
//
// Refs:
//   docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4
//   docs/superpowers/plans/2026-05-28-localgpt-phase-5.md Task 3

import { z } from "zod";

export const bookTableInputSchema = z.object({
  merchant_id: z
    .string()
    .uuid()
    .describe("the merchant.id returned by query_merchants"),
  party_size: z
    .number()
    .int()
    .min(1)
    .max(20)
    .describe("number of guests, 1-20"),
  requested_for: z
    .string()
    .describe("ISO timestamp with offset, e.g. 2026-06-01T19:30:00Z"),
  contact_name: z
    .string()
    .min(1)
    .describe("full name of the person making the booking, asked from the user"),
  contact_email: z
    .string()
    .email()
    .describe("contact email, asked from the user; do not invent"),
  notes: z
    .string()
    .max(500)
    .optional()
    .describe("optional dietary or accessibility notes"),
});

export type BookTableInput = z.infer<typeof bookTableInputSchema>;

interface BookingResponseOk {
  ok: true;
  booking_id: string;
  status: string;
  // Phase 7 Task 4 remediation: route handler catches 23505 unique_violation
  // from the partial index in migration 0009 and returns the existing
  // row. When idempotent=true the agent must NOT phrase the response as
  // "I just made a booking for you" -- the row was already there.
  idempotent: boolean;
}

interface BookingResponseErr {
  error: string;
}

export const bookTableTool = {
  name: "book_table" as const,
  description:
    "Submit a table booking request to a merchant. Bookings are pending until the merchant confirms by email. ALWAYS ask the user for their full name and contact email BEFORE calling this tool -- never invent these values. Use ONLY when the user has explicitly asked to book a table. Do NOT use to check opening hours -- use query_merchants for that.",
  inputSchema: bookTableInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      merchant_id: {
        type: "string",
        description: "the merchant.id returned by query_merchants",
      },
      party_size: {
        type: "number",
        description: "number of guests, 1-20",
      },
      requested_for: {
        type: "string",
        description: "ISO timestamp with offset, e.g. 2026-06-01T19:30:00Z",
      },
      contact_name: {
        type: "string",
        description: "full name from the user, do not invent",
      },
      contact_email: {
        type: "string",
        description: "email address from the user, do not invent",
      },
      notes: {
        type: "string",
        description: "optional dietary or accessibility notes",
      },
    },
    required: [
      "merchant_id",
      "party_size",
      "requested_for",
      "contact_name",
      "contact_email",
    ],
  },
  async run(args: BookTableInput): Promise<string> {
    const base = process.env.LOCALGPT_INTERNAL_BASE ?? "http://127.0.0.1:5116";
    let res: Response;
    try {
      res = await fetch(`${base}/api/booking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
    } catch {
      return "booking failed: could not reach the booking service. Please try again.";
    }
    if (!res.ok) {
      // Best-effort message extraction; fall back to status code.
      try {
        const body = (await res.json()) as BookingResponseErr;
        return `booking failed: ${body.error ?? `HTTP ${res.status}`}`;
      } catch {
        return `booking failed: HTTP ${res.status}`;
      }
    }
    let body: BookingResponseOk;
    try {
      body = (await res.json()) as BookingResponseOk;
    } catch {
      return "booking failed: malformed response from booking service.";
    }
    if (body.idempotent) {
      // Tool description guides the model: if idempotent=true, say "you
      // already have a pending booking" rather than "I just booked you".
      return `You already have a ${body.status} booking for this slot. Reference: ${body.booking_id}. The merchant will be in touch by email; no duplicate has been created.`;
    }
    return `Booking request submitted. Reference: ${body.booking_id}. Status: ${body.status}. The merchant will confirm by email.`;
  },
  citedSources(): string[] {
    return [];
  },
};
