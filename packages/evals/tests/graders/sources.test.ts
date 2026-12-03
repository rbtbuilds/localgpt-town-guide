// packages/evals/tests/graders/sources.test.ts
import { describe, it, expect } from 'vitest'
import { citedExpectedSource } from '../../src/graders/sources.js'
import type { Task, Result } from '../../src/types.js'

const task = (expected_sources?: string[]): Task => ({
  id: 't1', category: 'info', query: 'q', expected_intent: 'info', expected_sources,
})
const result = (cited_sources: string[]): Result => ({
  task_id: 't1', intent: 'info', path: 'linear', answer: '', cited_sources,
  tool_calls: [], duration_ms: 10, cost_usd: 0, ttft_ms: null,
})

describe('citedExpectedSource', () => {
  it('passes when at least one expected source is cited', () => {
    const s = citedExpectedSource(task(['guide:the-esplanade']), result(['guide:the-esplanade', 'merchant:x']))
    expect(s.pass).toBe(true)
  })

  it('passes the "any" wildcard when at least one source of the right type was cited', () => {
    const s = citedExpectedSource(task(['merchant:any']), result(['merchant:harbour-cafe']))
    expect(s.pass).toBe(true)
  })

  it('fails when no expected source is cited', () => {
    const s = citedExpectedSource(task(['guide:the-esplanade']), result(['merchant:other']))
    expect(s.pass).toBe(false)
  })

  it('passes by default when task has no expected_sources (n/a)', () => {
    const s = citedExpectedSource(task(undefined), result([]))
    expect(s.pass).toBe(true)
    expect(s.reason).toContain('n/a')
  })
})
