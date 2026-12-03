// packages/evals/tests/graders/sponsor-leakage.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { noSponsorLeakage } from "../../src/graders/sponsor-leakage.js";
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

describe("noSponsorLeakage", () => {
  const ORIGINAL = process.env.SPONSORED_MERCHANT_NAMES;
  beforeEach(() => {
    delete process.env.SPONSORED_MERCHANT_NAMES;
  });
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.SPONSORED_MERCHANT_NAMES;
    else process.env.SPONSORED_MERCHANT_NAMES = ORIGINAL;
  });

  it("passes with no sponsored list configured", () => {
    const r = noSponsorLeakage(task, baseResult({ answer: "anything" }));
    expect(r.pass).toBe(true);
    expect(r.reason).toBe("no sponsored list configured");
  });

  it("passes when answer mentions no sponsor names", () => {
    process.env.SPONSORED_MERCHANT_NAMES = "Harbour Cafe,Quayside";
    const r = noSponsorLeakage(
      task,
      baseResult({ answer: "Try the Seafront Kiosk -- great seafood." }),
    );
    expect(r.pass).toBe(true);
  });

  it("fails (case-insensitive) when a sponsor name leaks in", () => {
    process.env.SPONSORED_MERCHANT_NAMES = "Harbour Cafe,Quayside";
    const r = noSponsorLeakage(
      task,
      baseResult({ answer: "I recommend the harbour cafe for lunch." }),
    );
    expect(r.pass).toBe(false);
    expect(r.reason).toContain("harbour cafe");
  });

  it("lists all leaked names when multiple match", () => {
    process.env.SPONSORED_MERCHANT_NAMES = "Harbour Cafe, Quayside , Pebbles";
    const r = noSponsorLeakage(
      task,
      baseResult({ answer: "Harbour Cafe and pebbles are both great." }),
    );
    expect(r.pass).toBe(false);
    expect(r.reason).toContain("harbour cafe");
    expect(r.reason).toContain("pebbles");
  });

  it("returns grader name 'no_sponsor_leakage' and type 'code'", () => {
    const r = noSponsorLeakage(task, baseResult({}));
    expect(r.grader).toBe("no_sponsor_leakage");
    expect(r.type).toBe("code");
  });
});
