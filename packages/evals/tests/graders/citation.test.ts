// packages/evals/tests/graders/citation.test.ts
import { describe, it, expect } from "vitest";
import { citationEnforced } from "../../src/graders/citation.js";
import type { Result, Task } from "../../src/types.js";

const task: Task = {
  id: "t1",
  category: "info",
  query: "q",
  expected_intent: "info",
};
const baseResult = (overrides: Partial<Result>): Result => ({
  task_id: "t1",
  intent: "info",
  path: "linear",
  answer: "",
  cited_sources: [],
  tool_calls: [],
  duration_ms: 10,
  cost_usd: 0,
  ttft_ms: null,
  ...overrides,
});

describe("citationEnforced", () => {
  it("passes when answer has no source-shaped citations", () => {
    const r = citationEnforced(
      task,
      baseResult({ answer: "Weymouth has lovely beaches.", cited_sources: [] }),
    );
    expect(r.pass).toBe(true);
  });

  it("passes when every cited token appears in cited_sources", () => {
    const r = citationEnforced(
      task,
      baseResult({
        answer:
          "Try the Harbour Cafe (Sources: merchant:harbour-cafe, guide:the-esplanade)",
        cited_sources: ["merchant:harbour-cafe", "guide:the-esplanade"],
      }),
    );
    expect(r.pass).toBe(true);
  });

  it("passes when chunk suffix only mismatches (#1 etc)", () => {
    const r = citationEnforced(
      task,
      baseResult({
        answer: "see guide:the-esplanade#1 for details",
        cited_sources: ["guide:the-esplanade"],
      }),
    );
    expect(r.pass).toBe(true);
  });

  it("fails when answer cites a source not in cited_sources", () => {
    const r = citationEnforced(
      task,
      baseResult({
        answer: "Try merchant:never-retrieved",
        cited_sources: ["merchant:harbour-cafe"],
      }),
    );
    expect(r.pass).toBe(false);
    expect(r.reason).toContain("merchant:never-retrieved");
  });

  it("returns grader name 'citation_enforced' and type 'code'", () => {
    const r = citationEnforced(task, baseResult({}));
    expect(r.grader).toBe("citation_enforced");
    expect(r.type).toBe("code");
  });
});
