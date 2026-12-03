import { describe, expect, it } from "vitest";
import { SYSTEM } from "./output";

// The output guardrail must NOT reject the location-clarification turn: asking
// the user for their postcode (to find the nearest business) is legitimate,
// on-topic, and not a PII leak. It must also be town-agnostic for the rollout.
describe("output guardrail (clarification-aware + town-agnostic)", () => {
  it("treats asking for the user's postcode as safe / on-topic", () => {
    expect(SYSTEM).toMatch(/postcode/i);
  });

  it("treats clarifying questions / no-claim answers as citation_ok", () => {
    expect(SYSTEM).toMatch(/clarif/i);
  });

  it("does not hard-require the answer to be about Weymouth specifically", () => {
    expect(SYSTEM).not.toMatch(/about Weymouth specifically/);
  });
});
