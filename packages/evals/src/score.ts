// packages/evals/src/score.ts
//
// Scores one (task, result) pair: all code graders, plus the LLM judge unless
// skipped. The judge is isolated in a try/catch so a single malformed judge
// response (e.g. a model reply that fails the Zod schema) degrades to a
// `judge_error` row for THIS task instead of throwing out of the batch loop --
// which previously crashed the whole run and lost every result before any
// scorecard was written.
import type { GraderResult, Result, Task } from './types.js'
import { CODE_GRADERS, runJudge, judgeToGraderResults } from './graders/index.js'

export async function scoreTask(
  task: Task,
  result: Result,
  skipJudge: boolean,
): Promise<GraderResult[]> {
  const codeScores = CODE_GRADERS.map((g) => g(task, result))
  if (skipJudge) return codeScores
  try {
    const verdict = await runJudge(task, result)
    return [...codeScores, ...judgeToGraderResults(verdict)]
  } catch (err) {
    // A judge failure is a harness/LLM hiccup, not a property of the system
    // under test -- record it and keep going so the rest of the batch (and the
    // code-grader columns for this task) still produce a scorecard.
    return [
      ...codeScores,
      {
        grader: 'judge_error',
        type: 'llm',
        pass: false,
        reason: err instanceof Error ? err.message : 'judge failed',
      },
    ]
  }
}
