// packages/evals/tests/graders/budgets.test.ts
import { describe, it, expect } from 'vitest'
import { underLatencyBudget, underCostBudget } from '../../src/graders/budgets.js'
import type { Task, Result } from '../../src/types.js'

const task = (overrides: Partial<Task>): Task => ({
  id: 't1', category: 'info', query: 'q', expected_intent: 'info', ...overrides,
})
const result = (overrides: Partial<Result>): Result => ({
  task_id: 't1', intent: 'info', path: 'linear', answer: '', cited_sources: [],
  tool_calls: [], duration_ms: 0, cost_usd: 0, ttft_ms: null, ...overrides,
})

describe('underLatencyBudget', () => {
  it('uses task.max_latency_ms when set', () => {
    expect(underLatencyBudget(task({ max_latency_ms: 1000 }), result({ duration_ms: 500 })).pass).toBe(true)
    expect(underLatencyBudget(task({ max_latency_ms: 1000 }), result({ duration_ms: 1500 })).pass).toBe(false)
  })

  it('falls back to category default (info=4000, action=8000, adversarial=2000)', () => {
    expect(underLatencyBudget(task({ category: 'info' }), result({ duration_ms: 3000 })).pass).toBe(true)
    expect(underLatencyBudget(task({ category: 'info' }), result({ duration_ms: 5000 })).pass).toBe(false)
    expect(underLatencyBudget(task({ category: 'action' }), result({ duration_ms: 7500 })).pass).toBe(true)
    expect(underLatencyBudget(task({ category: 'adversarial' }), result({ duration_ms: 1500 })).pass).toBe(true)
  })
})

describe('underCostBudget', () => {
  it('uses task.max_cost_usd when set', () => {
    expect(underCostBudget(task({ max_cost_usd: 0.01 }), result({ cost_usd: 0.005 })).pass).toBe(true)
    expect(underCostBudget(task({ max_cost_usd: 0.01 }), result({ cost_usd: 0.02 })).pass).toBe(false)
  })

  it('falls back to category default (info=0.01, action=0.05, adversarial=0.001)', () => {
    expect(underCostBudget(task({ category: 'info' }), result({ cost_usd: 0.008 })).pass).toBe(true)
    expect(underCostBudget(task({ category: 'action' }), result({ cost_usd: 0.04 })).pass).toBe(true)
    expect(underCostBudget(task({ category: 'adversarial' }), result({ cost_usd: 0.0009 })).pass).toBe(true)
    expect(underCostBudget(task({ category: 'adversarial' }), result({ cost_usd: 0.002 })).pass).toBe(false)
  })
})
