// packages/evals/src/graders/tool-budget.ts
import type { GraderResult, Result, Task } from '../types.js'

export function underToolBudget(task: Task, result: Result): GraderResult {
  const budget = task.max_tool_calls ?? 3
  const used = result.tool_calls.length
  const pass = used <= budget
  return {
    grader: 'under_tool_budget',
    type: 'code',
    pass,
    score: used,
    reason: pass ? undefined : `${used} calls > ${budget} budget`,
  }
}
