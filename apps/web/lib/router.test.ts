import { describe, expect, it } from "vitest";
import { SYSTEM } from "./router";

// Proximity ("near me" / nearest) and local-services / tradesperson queries must
// route to the AGENT (action) path so find_nearby_merchants and the postcode
// follow-up are available. Town-agnostic, for the Dorset rollout.
describe("router scope (proximity + services -> action)", () => {
  it("routes near-me / nearest / proximity to the agent path", () => {
    expect(SYSTEM).toMatch(/near me|nearest|closest|proximity/i);
  });

  it("routes local services / tradespeople to action", () => {
    expect(SYSTEM).toMatch(/plumber|electrician|locksmith|tradesperson|services/i);
  });
});
