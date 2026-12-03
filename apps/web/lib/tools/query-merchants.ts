// query_merchants tool -- LIVE merchant directory queries (opening hours,
// tag filters, category). The agent reaches for this when the user wants
// "open now" or "dog-friendly cafes" style filtering, not general descriptions.
//
// merchants.status enum on this DB is ('pending','active','paused','cancelled'),
// so we filter on 'active' (the design plan's 'live' was wrong).

import { z } from "zod";
import type { Database } from "@localgpt/db";
import { supabaseService } from "@/lib/supabase/server";
import { MERCHANT_TAG_LIST } from "../merchant-tags";
import { withToolCache } from "../tool-result-cache";
import { extractSourceIdsFromJsonArray } from "./cited-sources";

type MerchantCategory = Database["public"]["Enums"]["merchant_category"];

// Phase 3 cache TTL: 1 min. Merchant data is live (opening hours, status).
// open_now answers shift across the minute boundary; keep TTL short.
const TTL_SECONDS = 60;

export const queryMerchantsInputSchema = z.object({
  open_now: z
    .boolean()
    .optional()
    .describe("only return merchants open at the current local time"),
  tags: z
    .array(z.string())
    .optional()
    .describe("require ALL these tags"),
  category: z.string().optional(),
  limit: z.number().int().min(1).max(10).default(5),
});

export type QueryMerchantsInput = z.infer<typeof queryMerchantsInputSchema>;

// hours_jsonb / address_jsonb / tags live on the 1:1 `listings` row, so the
// tool queries listings and inner-joins the merchant identity.
interface ListingWithMerchant {
  hours_jsonb: unknown;
  address_jsonb: unknown;
  tags: string[] | null;
  merchants: {
    id: string;
    slug: string | null;
    name: string;
    category: string | null;
    status: string;
  } | null;
}

export const queryMerchantsTool = {
  name: "query_merchants" as const,
  description:
    `Query LIVE merchant data. Use for: opening hours, whether a merchant is open NOW, ` +
    `filtering by tags (${MERCHANT_TAG_LIST}) or category (restaurant, cafe, pub, shop, hotel). ` +
    `Do NOT use for general descriptions -- search_corpus is better for that.`,
  inputSchema: queryMerchantsInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      open_now: {
        type: "boolean",
        description: "only return merchants open at the current local time",
      },
      tags: {
        type: "array",
        items: { type: "string" },
        description: "require ALL these tags",
      },
      category: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
    },
    required: [],
  },
  async run(args: QueryMerchantsInput): Promise<string> {
    const { value } = await withToolCache(
      "query_merchants",
      args,
      TTL_SECONDS,
      async () => {
        const sb = supabaseService();
        const limit = args.limit ?? 5;
        // hours_jsonb, address_jsonb and tags live on the 1:1 `listings` row,
        // not on `merchants`. Query listings and inner-join the merchant so the
        // select hits real columns (the old `merchants.opening_hours/address`
        // select errored at PostgREST, so the tool always soft-failed).
        let q = sb
          .from("listings")
          .select(
            "hours_jsonb, address_jsonb, tags, merchants!inner(id, slug, name, category, status)",
          )
          .eq("merchants.status", "active")
          .limit(limit);
        if (args.category)
          // category is free-form on the input schema (the agent passes a
          // bare string) but the column is the merchant_category enum.
          // Narrow at the boundary; PostgREST returns no rows if it's a
          // non-enum value, which is the desired behaviour.
          q = q.eq("merchants.category", args.category as MerchantCategory);
        if (args.tags && args.tags.length > 0)
          q = q.contains("tags", args.tags);

        const { data, error } = await q;
        if (error) return `error: ${error.message}`;
        // PostgREST runtime response carries the requested columns regardless
        // of typed-builder inference; coerce via unknown to our hand-rolled
        // row type so the rest of the function reads ergonomically.
        let rows = (
          (data ?? []) as unknown as ListingWithMerchant[]
        ).filter(
          (
            r,
          ): r is ListingWithMerchant & {
            merchants: NonNullable<ListingWithMerchant["merchants"]>;
          } => r.merchants != null,
        );
        if (args.open_now)
          rows = rows.filter((r) => isOpenNow(r.hours_jsonb));
        if (rows.length === 0) return "No matching merchants found.";

        return JSON.stringify(
          rows.map((r) => ({
            // id is the UUID that book_table requires -- without it the agent
            // has no way to bridge from "which merchant" to "book this one".
            id: r.merchants.id,
            source_id: `merchant:${r.merchants.slug ?? r.merchants.id}`,
            name: r.merchants.name,
            category: r.merchants.category,
            address: formatAddress(r.address_jsonb),
            tags: r.tags,
          })),
        );
      },
    );
    return value;
  },
  citedSources(out: string): string[] {
    return extractSourceIdsFromJsonArray(out);
  },
};

// Build a single comma-joined address string from an address_jsonb object
// ({ line1, line2, city, postcode }). Returns null when no parts are present.
function formatAddress(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const parts = [a.line1, a.line2, a.city, a.postcode].filter(
    (x): x is string => typeof x === "string" && x.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

// hours_jsonb has two shapes in the wild (see build-rag-index.ts): the seed
// shape { mon: [["09:00","17:00"], ...] } (3-letter keys, arrays of
// [open,close] tuples) and the harvest shape { monday: "09:00-17:00" }
// (full-day keys, an "HH:MM-HH:MM" string, optionally comma-separated ranges).
// isOpenNow accepts both, keyed off the CURRENT Europe/London weekday + time
// so "open now" is correct under BST (the old check used server-local time and
// only understood a {open,close} shape that the data never actually used).
const LONDON_WEEKDAY = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "long",
});
const LONDON_HM = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function toMinutes(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

// Parse one day's value (either shape) into [openMinutes, closeMinutes] ranges.
function dayRanges(value: unknown): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const fromString = (s: string) => {
    for (const part of s.split(",")) {
      const seg = part.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (!seg) continue;
      const a = toMinutes(seg[1] ?? "");
      const b = toMinutes(seg[2] ?? "");
      if (a != null && b != null) out.push([a, b]);
    }
  };
  if (typeof value === "string") {
    fromString(value);
  } else if (Array.isArray(value)) {
    for (const r of value) {
      if (typeof r === "string") {
        fromString(r);
      } else if (
        Array.isArray(r) &&
        r.length === 2 &&
        typeof r[0] === "string" &&
        typeof r[1] === "string"
      ) {
        const a = toMinutes(r[0]);
        const b = toMinutes(r[1]);
        if (a != null && b != null) out.push([a, b]);
      }
    }
  }
  return out;
}

export function isOpenNow(hours: unknown, now: Date = new Date()): boolean {
  if (!hours || typeof hours !== "object") return false;
  const rec = hours as Record<string, unknown>;
  const full = LONDON_WEEKDAY.format(now).toLowerCase(); // e.g. "monday"
  const ranges = dayRanges(rec[full] ?? rec[full.slice(0, 3)]); // full or "mon"
  if (ranges.length === 0) return false;
  const parts = LONDON_HM.formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const cur = h * 60 + m;
  return ranges.some(([open, close]) =>
    close >= open ? cur >= open && cur <= close : cur >= open || cur <= close,
  );
}
