import { describe, expect, it } from "vitest";

// The tools import @/lib/supabase/server (supabaseService is lazy, so import is
// safe), but mocking keeps the import graph inert and matches the pattern used
// by nearby-merchants.test.ts.
import { vi } from "vitest";
vi.mock("@/lib/supabase/server", () => ({ supabaseService: vi.fn() }));

import { extractSourceIdsFromJsonArray } from "./cited-sources";
import { queryEventsTool } from "./query-events";
import { queryMerchantsTool } from "./query-merchants";

// Characterization tests: these pin the EXACT current behaviour of the
// extractor that was previously inlined in query-events and query-merchants,
// so the extraction-into-a-shared-helper refactor is provably behaviour
// preserving. They deliberately capture the quirks (String() coercion keeps
// 0 -> "0" and null -> "null"; only the empty string is dropped by the
// Boolean filter) rather than an idealised contract.
describe("extractSourceIdsFromJsonArray", () => {
  it("returns source_id strings in array order", () => {
    expect(
      extractSourceIdsFromJsonArray(
        JSON.stringify([{ source_id: "merchant:a" }, { source_id: "event:b" }]),
      ),
    ).toEqual(["merchant:a", "event:b"]);
  });

  it("drops elements with no source_id key", () => {
    expect(
      extractSourceIdsFromJsonArray(
        JSON.stringify([{ source_id: "a" }, { name: "x" }, { source_id: "b" }]),
      ),
    ).toEqual(["a", "b"]);
  });

  it("drops an empty-string source_id (falsy after coercion)", () => {
    expect(
      extractSourceIdsFromJsonArray(
        JSON.stringify([{ source_id: "" }, { source_id: "keep" }]),
      ),
    ).toEqual(["keep"]);
  });

  it("String()-coerces non-string source_id and keeps it (incl. 0)", () => {
    expect(
      extractSourceIdsFromJsonArray(
        JSON.stringify([{ source_id: 42 }, { source_id: 0 }]),
      ),
    ).toEqual(["42", "0"]);
  });

  it("drops non-object array elements (null, primitives)", () => {
    expect(
      extractSourceIdsFromJsonArray(
        JSON.stringify([null, "str", { source_id: "a" }]),
      ),
    ).toEqual(["a"]);
  });

  it("returns [] for non-array JSON", () => {
    expect(extractSourceIdsFromJsonArray(JSON.stringify({}))).toEqual([]);
    expect(extractSourceIdsFromJsonArray(JSON.stringify("x"))).toEqual([]);
  });

  it("returns [] for invalid JSON (catch path)", () => {
    expect(extractSourceIdsFromJsonArray("{not json")).toEqual([]);
  });
});

// Delegation: both tools must produce byte-identical output to the shared
// helper across representative inputs (drop + keep + coercion + error paths).
describe("query_events and query_merchants delegate to the shared extractor", () => {
  const inputs = [
    JSON.stringify([{ source_id: "merchant:a" }, { name: "x" }, { source_id: 0 }]),
    JSON.stringify([{ source_id: "" }]),
    JSON.stringify({}),
    "{not json",
  ];
  for (const out of inputs) {
    it(`matches the helper for input ${out.slice(0, 28)}`, () => {
      const expected = extractSourceIdsFromJsonArray(out);
      expect(queryEventsTool.citedSources(out)).toEqual(expected);
      expect(queryMerchantsTool.citedSources(out)).toEqual(expected);
    });
  }
});
