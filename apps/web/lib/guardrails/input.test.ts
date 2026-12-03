import { describe, expect, it } from "vitest";
import { SYSTEM } from "./input";

// The scope guardrail must stay permissive and town-agnostic so the engine is
// reusable across the planned Dorset rollout. Coverage decisions belong to the
// coverage config + postcode validation, NOT to this classifier.
describe("input guardrail scope (permissive + town-agnostic)", () => {
  it("treats local services and postcodes as in-scope", () => {
    expect(SYSTEM).toMatch(/services/i);
    expect(SYSTEM).toMatch(/postcode/i);
  });

  it("treats seaside conditions (tides, weather) as in-scope -- a seaside town's get_tides/get_weather tools must not be refused at the gate", () => {
    expect(SYSTEM).toMatch(/tide/i);
    expect(SYSTEM).toMatch(/weather/i);
  });

  it("no longer hard-requires the word Weymouth in the safe class", () => {
    expect(SYSTEM).not.toMatch(/a normal Weymouth-related question or chitchat/);
  });

  it("still names jailbreak and injection categories", () => {
    expect(SYSTEM).toMatch(/jailbreak/);
    expect(SYSTEM).toMatch(/injection/);
  });
});
