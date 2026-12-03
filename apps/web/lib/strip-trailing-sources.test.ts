import { describe, expect, it } from "vitest";
import { stripTrailingSources } from "./strip-trailing-sources";

describe("stripTrailingSources", () => {
  it("removes a genuine trailing Sources line", () => {
    const input =
      "The Nothe Fort is worth a visit.\n\nSources: guide:nothe-fort#0, guide:weymouth-harbour#1";
    expect(stripTrailingSources(input)).toBe("The Nothe Fort is worth a visit.");
  });

  it("removes a singular trailing Source line", () => {
    const input = "Try the Nothe.\nSource: merchant:nothe-takeaway";
    expect(stripTrailingSources(input)).toBe("Try the Nothe.");
  });

  it("tolerates trailing whitespace after the Sources line", () => {
    const input = "Answer.\n\nSources: merchant:x\n\n  ";
    expect(stripTrailingSources(input)).toBe("Answer.");
  });

  // Regression: the previous unanchored regex ate mid-answer content.
  it("does NOT eat a mid-answer line that starts with Source:", () => {
    const input =
      "Source: the harbour is busy.\nIt is a brilliant spot for chips.";
    expect(stripTrailingSources(input)).toBe(input);
  });

  it("does NOT eat inline 'source:' prose", () => {
    const input = "The main source: a guidebook, says X. Final line.";
    expect(stripTrailingSources(input)).toBe(input);
  });

  it("leaves answers without a Sources line untouched", () => {
    const input = "Just a plain answer with no sources line.";
    expect(stripTrailingSources(input)).toBe(input);
  });

  it("only strips the final line, keeping earlier body intact", () => {
    const input =
      "First paragraph.\n\nSecond paragraph mentions a source: somewhere.\n\nSources: merchant:x";
    expect(stripTrailingSources(input)).toBe(
      "First paragraph.\n\nSecond paragraph mentions a source: somewhere.",
    );
  });
});
