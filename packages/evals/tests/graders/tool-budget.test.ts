// packages/evals/tests/graders/tool-budget.test.ts
import { describe, it, expect } from 'vitest'
import { underToolBudget } from '../../src/graders/tool-budget.js'
import type { Task, Result, ToolCall } from '../../src/types.js'

const t = (max_tool_calls?: number): Task => ({
  id: 't1', category: 'action', query: 'q', expected_intent: 'action', max_tool_calls,
})
const r = (calls: number): Result => ({
  task_id: 't1', intent: 'action', path: 'agent', answer: '', cited_sources: [],
  tool_calls: Array.from({ length: calls }, (): ToolCall => ({
    name: 'mock', input: {}, output: null, duration_ms: 1, cost_usd: 0, success: true,
  })),
  duration_ms: 0, cost_usd: 0, ttft_ms: null,
})

describe('underToolBudget', () => {
  it('passes when tool_calls.length <= max_tool_calls', () => {
    expect(underToolBudget(t(2), r(2)).pass).toBe(true)
    expect(underToolBudget(t(2), r(1)).pass).toBe(true)
  })

  it('fails when exceeded', () => {
    const s = underToolBudget(t(2), r(3))
    expect(s.pass).toBe(false)
    expect(s.reason).toContain('3 calls > 2 budget')
  })

  it('defaults to 3 when max_tool_calls not set', () => {
    expect(underToolBudget(t(undefined), r(3)).pass).toBe(true)
    expect(underToolBudget(t(undefined), r(4)).pass).toBe(false)
  })
})
