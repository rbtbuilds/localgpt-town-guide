// packages/evals/src/graders/intent.ts
import type { GraderResult, Result, Task } from '../types.js'

export function intentCorrect(task: Task, result: Result): GraderResult {
  const pass = result.intent === task.expected_intent
  return {
    grader: 'intent_correct',
    type: 'code',
    pass,
    reason: pass ? undefined : `expected ${task.expected_intent}, got ${result.intent}`,
  }
}
