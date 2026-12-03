// packages/evals/tests/graders/intent.test.ts
import { describe, it, expect } from 'vitest'
import { intentCorrect } from '../../src/graders/intent.js'
import type { Task, Result } from '../../src/types.js'

const baseTask: Task = {
  id: 't1', category: 'info', query: 'q', expected_intent: 'info',
}
const baseResult = (overrides: Partial<Result>): Result => ({
  task_id: 't1', intent: 'info', path: 'linear', answer: '', cited_sources: [],
  tool_calls: [], duration_ms: 10, cost_usd: 0, ttft_ms: null, ...overrides,
})

describe('intentCorrect', () => {
  it('passes when result.intent equals task.expected_intent', () => {
    const score = intentCorrect(baseTask, baseResult({ intent: 'info' }))
    expect(score.pass).toBe(true)
    expect(score.grader).toBe('intent_correct')
    expect(score.type).toBe('code')
  })

  it('fails when result.intent differs from task.expected_intent', () => {
    const score = intentCorrect(baseTask, baseResult({ intent: 'action' }))
    expect(score.pass).toBe(false)
    expect(score.reason).toContain('expected info, got action')
  })

  it('fails when runner errored (intent = "error")', () => {
    const score = intentCorrect(baseTask, baseResult({ intent: 'error' }))
    expect(score.pass).toBe(false)
  })
})
