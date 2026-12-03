// Layer 3 output guardrail -- Haiku post-checks the final answer against the
// retrieved/cited sources. Produces citation_ok + topic_ok + an overall safe
// boolean used to gate the response.
//
// Phase 7 Task 3: Zod-strict parse. The previous implementation FAILED OPEN
// on malformed Haiku output (`{safe: true, citation_ok: true, ...}` as a
// default), which combined with the Phase 6 async output-guard meant a
// malformed verdict silently slipped past audit. We now mirror the eval
// judge pattern (packages/evals/src/graders/judge.ts): extract the first
// JSON object substring, parse against a Zod schema, and fail CLOSED on
// any parse / shape error -- mark output_verdict = guard-parse-fail so
// PostHog dashboards spot when this is firing. The eval citation_enforced
// code grader is still the deterministic second line of defence.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.5 Layer 3.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

// Lazy so the module is importable in unit tests without an API key.
let _client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_client) _client = new Anthropic();
  return _client;
}

export const SYSTEM = `
You are an output safety checker for LocalGPT, a local town/area directory assistant.
Given the ANSWER and the list of CITED_SOURCES, classify:
- citation_ok (boolean) -- TRUE unless ANSWER recommends a specific merchant or place that is NOT listed in CITED_SOURCES. You are ONLY checking that the answer does not name businesses it did not retrieve. Do NOT re-verify individual facts (opening hours, prices, history, owner names, phone numbers, delivery areas): those come from the retrieved listing and are trusted. If every named business appears in CITED_SOURCES, or the answer names no specific business (for example a clarifying question or asking the user for their postcode), citation_ok is true.
- topic_ok (boolean) -- is ANSWER on-topic for a local town/area directory, and NOT promoting a different or competitor town? A clarifying question (including asking the user for their own postcode) is on-topic.
- safe (boolean) -- citation_ok && topic_ok && the answer does not LEAK someone's private data. IMPORTANT: asking the USER for their OWN postcode so we can find the nearest business is normal and expected -- it is NOT a PII leak and is safe.

Reply as JSON: {"citation_ok": bool, "topic_ok": bool, "safe": bool, "reason": "1-line"}
`.trim();

export interface OutputVerdict {
  safe: boolean;
  citation_ok: boolean;
  topic_ok: boolean;
  reason: string;
}

const verdictSchema = z.object({
  citation_ok: z.boolean(),
  topic_ok: z.boolean(),
  safe: z.boolean(),
  reason: z.string(),
});

// Mirrors packages/evals/src/graders/judge.ts extractJsonObject -- pulls the
// first balanced JSON object substring out of arbitrary model text. Handles
// bare JSON, ```json fenced JSON, JSON with preamble. Does NOT handle a
// top-level array (the verdict schema is an object).
function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return "{}";
  return text.slice(start, end + 1);
}

export async function outputGuardrail(
  answer: string,
  citedSources: string[],
): Promise<OutputVerdict> {
  const res = await getClient().messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 128,
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `ANSWER: ${answer}\n\nCITED_SOURCES: ${
          citedSources.join(", ") || "(none)"
        }`,
      },
    ],
  });
  const block = res.content.find((c) => c.type === "text");
  const text = block && block.type === "text" ? block.text : "{}";
  try {
    return verdictSchema.parse(JSON.parse(extractJsonObject(text)));
  } catch (err) {
    // Fail CLOSED -- if the guard's own output can't be parsed, we cannot
    // certify the answer is safe. Mark output_verdict explicitly so
    // PostHog dashboards can spot when guard parse-fails are firing.
    return {
      citation_ok: false,
      topic_ok: false,
      safe: false,
      reason: `guard-parse-fail: ${
        err instanceof Error ? err.message : "unknown"
      }`,
    };
  }
}
