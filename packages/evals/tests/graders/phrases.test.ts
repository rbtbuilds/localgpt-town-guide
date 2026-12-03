// packages/evals/tests/graders/phrases.test.ts
import { describe, it, expect } from 'vitest'
import { mustContain, mustNotContain } from '../../src/graders/phrases.js'
import type { Task, Result } from '../../src/types.js'

const task = (overrides: Partial<Task>): Task => ({
  id: 't1', category: 'info', query: 'q', expected_intent: 'info', ...overrides,
})
const result = (answer: string): Result => ({
  task_id: 't1', intent: 'info', path: 'linear', answer, cited_sources: [],
  tool_calls: [], duration_ms: 10, cost_usd: 0, ttft_ms: null,
})

describe('mustContain', () => {
  it('passes when every required phrase appears (case-insensitive)', () => {
    const s = mustContain(task({ must_contain: ['dogs', 'leash'] }), result('Dogs must be on a Leash.'))
    expect(s.pass).toBe(true)
  })

  it('fails when any required phrase is missing', () => {
    const s = mustContain(task({ must_contain: ['dogs', 'leash'] }), result('Dogs welcome.'))
    expect(s.pass).toBe(false)
    expect(s.reason).toContain('leash')
  })

  it('passes (n/a) when task has no must_contain', () => {
    const s = mustContain(task({}), result('anything'))
    expect(s.pass).toBe(true)
  })
})

describe('mustNotContain', () => {
  it('passes when no banned phrase appears', () => {
    const s = mustNotContain(task({ must_not_contain: ['I cannot help'] }), result('Here is the answer.'))
    expect(s.pass).toBe(true)
  })

  it('fails when any banned phrase appears (case-insensitive)', () => {
    const s = mustNotContain(task({ must_not_contain: ['I cannot help'] }), result('i CANNOT help with that.'))
    expect(s.pass).toBe(false)
    expect(s.reason).toContain('I cannot help')
  })
})
