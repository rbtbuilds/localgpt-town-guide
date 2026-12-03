// packages/evals/src/graders/budgets.ts
import type { GraderResult, Result, Task } from '../types.js'

const LATENCY_DEFAULTS_MS: Record<Task['category'], number> = {
  info: 4000,
  action: 8000,
  ambiguous: 4000,
  adversarial: 2000,
}

const COST_DEFAULTS_USD: Record<Task['category'], number> = {
  info: 0.01,
  action: 0.05,
  ambiguous: 0.01,
  adversarial: 0.001,
}

export function underLatencyBudget(task: Task, result: Result): GraderResult {
  const budget = task.max_latency_ms ?? LATENCY_DEFAULTS_MS[task.category]
  const pass = result.duration_ms <= budget
  return {
    grader: 'under_latency_budget',
    type: 'code',
    pass,
    score: result.duration_ms,
    reason: pass ? undefined : `${result.duration_ms}ms > ${budget}ms budget`,
  }
}

export function underCostBudget(task: Task, result: Result): GraderResult {
  const budget = task.max_cost_usd ?? COST_DEFAULTS_USD[task.category]
  const pass = result.cost_usd <= budget
  return {
    grader: 'under_cost_budget',
    type: 'code',
    pass,
    score: result.cost_usd,
    reason: pass ? undefined : `$${result.cost_usd.toFixed(4)} > $${budget.toFixed(4)} budget`,
  }
}
