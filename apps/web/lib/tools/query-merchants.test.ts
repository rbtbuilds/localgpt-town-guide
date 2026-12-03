import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ supabaseService: vi.fn() }));
// The tool-result cache is an optimization, not behaviour (it soft-fails to
// produce() on a Redis outage). Bypass it so run() tests exercise the query +
// mapping logic directly without a live Redis.
vi.mock("../tool-result-cache", () => ({
  withToolCache: (
    _tool: string,
    _input: unknown,
    _ttl: number,
    produce: () => Promise<string>,
  ) => produce().then((value) => ({ value, hit: false })),
}));

import { supabaseService } from "@/lib/supabase/server";
import { queryMerchantsTool, isOpenNow } from "./query-merchants";

const mockedSb = vi.mocked(supabaseService);
afterEach(() => vi.clearAllMocks());

// A chainable Supabase stub that RECORDS the query it was asked to build and
// resolves (thenable) to a PostgREST { data, error } shape. The builder stays
// chainable AFTER .limit() because query_merchants appends .eq()/.contains()
// conditionally after the limit.
interface RecBuilder {
  from(t: string): RecBuilder;
  select(c: string): RecBuilder;
  eq(k: string, v: unknown): RecBuilder;
  contains(k: string, v: unknown): RecBuilder;
  limit(n: number): RecBuilder;
  then(res: (x: { data: unknown; error: null }) => unknown): Promise<unknown>;
}
function recording(rows: unknown[]): {
  builder: RecBuilder;
  calls: {
    from: string[];
    select: string[];
    eq: [string, unknown][];
    contains: [string, unknown][];
  };
} {
  const calls = {
    from: [] as string[],
    select: [] as string[],
    eq: [] as [string, unknown][],
    contains: [] as [string, unknown][],
  };
  const builder: RecBuilder = {
    from(t) {
      calls.from.push(t);
      return builder;
    },
    select(c) {
      calls.select.push(c);
      return builder;
    },
    eq(k, v) {
      calls.eq.push([k, v]);
      return builder;
    },
    contains(k, v) {
      calls.contains.push([k, v]);
      return builder;
    },
    limit() {
      return builder;
    },
    then(res) {
      return Promise.resolve({ data: rows, error: null as null }).then(res);
    },
  };
  return { builder, calls };
}

function useRows(rows: unknown[]): ReturnType<typeof recording>["calls"] {
  const { builder, calls } = recording(rows);
  mockedSb.mockReturnValue(builder as unknown as ReturnType<typeof supabaseService>);
  return calls;
}

const JOINED_ROW = {
  hours_jsonb: { monday: "09:00-17:00" },
  address_jsonb: { line1: "1 High St", city: "Weymouth", postcode: "DT4 8TX" },
  tags: ["dog_friendly"],
  merchants: {
    id: "uuid-1",
    slug: "harbour-cafe",
    name: "Harbour Cafe",
    category: "restaurant",
    status: "active",
  },
};

// Fixed instants (verified): noon UTC on 2026-06-15 is Monday 13:00 in
// Europe/London (BST); 20:00 UTC is Monday 21:00; 14:00 UTC is Monday 15:00;
// noon UTC on 2026-01-12 is Monday 12:00 (GMT, winter -- proves the check is
// timezone-correct, not server-local).
const MON_1300 = new Date("2026-06-15T12:00:00Z");
const MON_2100 = new Date("2026-06-15T20:00:00Z");
const MON_1500 = new Date("2026-06-15T14:00:00Z");
const MON_1200_GMT = new Date("2026-01-12T12:00:00Z");

describe("isOpenNow: parses BOTH real hours_jsonb shapes in Europe/London", () => {
  it("seed shape { mon: [[open,close]] } open on a BST Monday afternoon", () => {
    expect(isOpenNow({ mon: [["09:00", "17:00"]] }, MON_1300)).toBe(true);
  });
  it("harvest shape { monday: 'HH:MM-HH:MM' } open on a BST Monday afternoon", () => {
    expect(isOpenNow({ monday: "09:00-17:00" }, MON_1300)).toBe(true);
  });
  it("closed when only OTHER days have hours", () => {
    expect(isOpenNow({ tuesday: "09:00-17:00" }, MON_1300)).toBe(false);
  });
  it("closed when current time is outside the range", () => {
    expect(isOpenNow({ monday: "09:00-17:00" }, MON_2100)).toBe(false);
  });
  it("multi-range string: closed in the gap between ranges", () => {
    expect(isOpenNow({ monday: "09:00-13:00, 17:00-22:00" }, MON_1500)).toBe(false);
  });
  it("multi-range seed tuples: open in the second range", () => {
    expect(
      isOpenNow({ mon: [["09:00", "13:00"], ["17:00", "22:00"]] }, MON_2100),
    ).toBe(true);
  });
  it("uses Europe/London not server-local time (GMT winter Monday noon)", () => {
    expect(isOpenNow({ monday: "09:00-17:00" }, MON_1200_GMT)).toBe(true);
  });
  it("empty / malformed values are treated as closed", () => {
    expect(isOpenNow({}, MON_1300)).toBe(false);
    expect(isOpenNow({ monday: "weird" }, MON_1300)).toBe(false);
    expect(isOpenNow(null, MON_1300)).toBe(false);
  });
});

describe("queryMerchantsTool.run: queries listings (not merchants) for hours/address/tags", () => {
  it("selects from listings, joins merchants, and never references the nonexistent columns", async () => {
    const calls = useRows([JOINED_ROW]);
    await queryMerchantsTool.run({ limit: 5 });
    expect(calls.from).toContain("listings");
    const select = calls.select.join(" ");
    expect(select).toMatch(/hours_jsonb/);
    expect(select).toMatch(/address_jsonb/);
    expect(select).toMatch(/merchants/);
    // The bug: these columns do not exist on `merchants`.
    expect(select).not.toMatch(/opening_hours/);
  });

  it("maps output from the joined shape (formatted address + merchant source_id)", async () => {
    useRows([JOINED_ROW]);
    const out = await queryMerchantsTool.run({ limit: 5 });
    const parsed = JSON.parse(out) as Array<Record<string, unknown>>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: "uuid-1",
      source_id: "merchant:harbour-cafe",
      name: "Harbour Cafe",
      category: "restaurant",
      address: "1 High St, Weymouth, DT4 8TX",
      tags: ["dog_friendly"],
    });
  });

  it("category filter targets merchants.category (the joined table)", async () => {
    const calls = useRows([JOINED_ROW]);
    await queryMerchantsTool.run({ category: "restaurant", limit: 5 });
    expect(calls.eq).toContainEqual(["merchants.category", "restaurant"]);
  });

  it("tag filter targets listings.tags via contains", async () => {
    const calls = useRows([JOINED_ROW]);
    await queryMerchantsTool.run({ tags: ["dog_friendly"], limit: 5 });
    expect(calls.contains).toContainEqual(["tags", ["dog_friendly"]]);
  });

  it("surfaces a friendly message when no rows match", async () => {
    useRows([]);
    const out = await queryMerchantsTool.run({ limit: 5 });
    expect(out).toMatch(/no matching merchants/i);
  });
});
