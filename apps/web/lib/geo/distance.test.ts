import { describe, expect, it } from "vitest";
import { haversineKm } from "./distance";

describe("haversineKm", () => {
  it("is ~0 for identical points", () => {
    expect(haversineKm(50.61, -2.45, 50.61, -2.45)).toBeCloseTo(0, 5);
  });

  it("Weymouth town -> Portland is ~6-9km", () => {
    const d = haversineKm(50.6105, -2.4575, 50.5436, -2.4445);
    expect(d).toBeGreaterThan(5);
    expect(d).toBeLessThan(9);
  });

  it("is symmetric", () => {
    const a = haversineKm(50.61, -2.45, 50.54, -2.44);
    const b = haversineKm(50.54, -2.44, 50.61, -2.45);
    expect(a).toBeCloseTo(b, 10);
  });
});
