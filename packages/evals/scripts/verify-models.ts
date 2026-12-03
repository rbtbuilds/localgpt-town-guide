// packages/evals/scripts/verify-models.ts
//
// Verifies the three Anthropic model IDs we depend on actually resolve.
// Run once after ANTHROPIC_API_KEY is provisioned, before any other
// eval round. Exits non-zero if any model 404s -- gates downstream
// pnpm scripts.

import Anthropic from "@anthropic-ai/sdk";

const REQUIRED = [
  "claude-sonnet-4-6",
  "claude-haiku-4-5-20251001",
  "claude-opus-4-7",
];

async function main(): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("[verify-models] ANTHROPIC_API_KEY not set");
    process.exit(2);
  }
  const client = new Anthropic();
  const failures: string[] = [];
  for (const id of REQUIRED) {
    try {
      // 1-token ping per model. Cheap (~$0.0001 each).
      await client.messages.create({
        model: id,
        max_tokens: 1,
        messages: [{ role: "user", content: "ok" }],
      });
      console.log(`[verify-models] ${id}: OK`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "unknown";
      console.error(`[verify-models] ${id}: FAIL -- ${msg}`);
      failures.push(id);
    }
  }
  if (failures.length > 0) {
    console.error(
      `[verify-models] ${failures.length} model(s) failed: ${failures.join(", ")}`,
    );
    process.exit(1);
  }
  console.log("[verify-models] all models resolved");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
