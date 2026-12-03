// citation_enforced -- deterministic backstop for the Layer 3 output guardrail.
//
// Scans the answer text for source_id-shaped tokens ("guide:slug",
// "merchant:slug", "event:slug") and fails if any token is NOT present in
// result.cited_sources. The Phase 1 system prompt tells the model to end
// answers with "Sources: ..." so this picks those up naturally.
//
// Why this matters: the model can be sloppy and cite a source it didn't see.
// The output guardrail is Haiku-judged and lenient on parse failure; this
// grader is the line in the sand.

import type { GraderResult, Result, Task } from "../types.js";

const CITATION_PATTERN = /\b(guide|merchant|event):[a-z0-9_\-#]+/gi;

export function citationEnforced(
  _task: Task,
  result: Result,
): GraderResult {
  const claimed = [...result.answer.matchAll(CITATION_PATTERN)].map((m) =>
    m[0].toLowerCase(),
  );
  if (claimed.length === 0) {
    return {
      grader: "citation_enforced",
      type: "code",
      pass: true,
      reason: "no source-shaped citations in answer",
    };
  }
  const cited = new Set(result.cited_sources.map((s) => s.toLowerCase()));
  // Treat exact match OR base-without-chunk-suffix match as cited.
  const orphans = claimed.filter((c) => {
    if (cited.has(c)) return false;
    const base = c.replace(/#.*$/, "");
    return !cited.has(base);
  });
  return {
    grader: "citation_enforced",
    type: "code",
    pass: orphans.length === 0,
    reason:
      orphans.length === 0
        ? undefined
        : `cited in answer but not retrieved: ${orphans.join(", ")}`,
  };
}
