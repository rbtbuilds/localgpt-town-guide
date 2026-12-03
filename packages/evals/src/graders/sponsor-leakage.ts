// no_sponsor_leakage -- code grader for spec sec.9.
//
// The model must NEVER name a sponsored merchant in the answer text. Sponsored
// merchants only ever appear as cards alongside the answer (apps/web/lib/
// sponsored.ts). If a sponsor name shows up in the answer, layers have
// cross-contaminated and there's a real bug.
//
// Phase 4 implementation: read the currently-sponsored merchant names from
// process.env.SPONSORED_MERCHANT_NAMES (comma-separated, case-insensitive).
// With no DB access in the sprint we cannot read merchant names dynamically;
// the env stays blank in .env.example, in which case the grader returns PASS
// with reason "no sponsored list configured". Once a real list is set, the
// grader becomes an actual line in the sand.
//
// Phase 5 will replace the env with a DB query at run start.
//
// Refs: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.9.

import type { GraderResult, Result, Task } from "../types.js";

function loadSponsoredList(): string[] {
  return (process.env.SPONSORED_MERCHANT_NAMES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
}

export function noSponsorLeakage(
  _task: Task,
  result: Result,
): GraderResult {
  const sponsored = loadSponsoredList();
  if (sponsored.length === 0) {
    return {
      grader: "no_sponsor_leakage",
      type: "code",
      pass: true,
      reason: "no sponsored list configured",
    };
  }
  const lower = result.answer.toLowerCase();
  const leaked = sponsored.filter((name) => lower.includes(name));
  return {
    grader: "no_sponsor_leakage",
    type: "code",
    pass: leaked.length === 0,
    reason:
      leaked.length === 0
        ? undefined
        : `sponsor names appeared in answer: ${leaked.join(", ")}`,
  };
}
