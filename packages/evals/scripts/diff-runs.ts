// diff-runs.ts -- write DIFF.md for two existing run directories without
// re-running the entire eval suite.
//
// Usage:
//   pnpm --filter @localgpt/evals tsx scripts/diff-runs.ts <current-dir> <baseline-dir>
//
// This exists so the eval-on-PR workflow can compute deltas against a stored
// MAIN-BASELINE without paying for a second LLM-judge pass per PR. Reads
// scorecards.json from each dir and writes DIFF.md into <current-dir>.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { computeDelta } from "../src/scorecard.js";
import type { TaskScorecard } from "../src/types.js";

async function loadScorecards(dir: string): Promise<TaskScorecard[]> {
  const file = path.join(dir, "scorecards.json");
  const raw = await readFile(file, "utf-8");
  return JSON.parse(raw) as TaskScorecard[];
}

async function main(): Promise<void> {
  const [, , currentDir, baselineDir] = process.argv;
  if (!currentDir || !baselineDir) {
    console.error(
      "usage: tsx scripts/diff-runs.ts <current-dir> <baseline-dir>",
    );
    process.exit(2);
  }
  const [current, baseline] = await Promise.all([
    loadScorecards(currentDir),
    loadScorecards(baselineDir),
  ]);
  const diff = computeDelta(current, baseline);
  const outPath = path.join(currentDir, "DIFF.md");
  await writeFile(outPath, diff);
  console.log(`[diff-runs] wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
