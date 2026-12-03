import { describe, expect, it } from "vitest";
import { COVERAGE_AREA_NAME, isInCoverage } from "./coverage";

// Phase 1 coverage = Weymouth + Portland (DT3/4/5). This test also pins the
// expansion contract: only the outcode set decides coverage, so widening to all
// Dorset is a one-line change in coverage.ts with no caller edits.
describe("coverage (phase 1: Weymouth + Portland)", () => {
  it("accepts DT3 / DT4 / DT5 outcodes", () => {
    expect(isInCoverage({ outcode: "DT4", admin_district: "Dorset" })).toBe(true);
    expect(isInCoverage({ outcode: "DT3", admin_district: "Dorset" })).toBe(true);
    expect(isInCoverage({ outcode: "DT5", admin_district: "Dorset" })).toBe(true);
  });

  it("is case / whitespace tolerant", () => {
    expect(isInCoverage({ outcode: " dt4 " })).toBe(true);
  });

  it("rejects other Dorset outcodes for now (DT1 Dorchester, DT6 Bridport)", () => {
    expect(isInCoverage({ outcode: "DT1", admin_district: "Dorset" })).toBe(false);
    expect(isInCoverage({ outcode: "DT6", admin_district: "Dorset" })).toBe(false);
  });

  it("rejects out-of-county (SW1A London)", () => {
    expect(isInCoverage({ outcode: "SW1A", admin_district: "Westminster" })).toBe(false);
  });

  it("names the configured area", () => {
    expect(COVERAGE_AREA_NAME).toBe("Weymouth + Portland");
  });
});
