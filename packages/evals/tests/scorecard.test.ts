// packages/evals/tests/scorecard.test.ts
import { describe, it, expect } from 'vitest'
import { formatTable, computeDelta } from '../src/scorecard.js'
import type { TaskScorecard } from '../src/types.js'

const sc = (id: string, scores: { grader: string; pass: boolean }[]): TaskScorecard => ({
  task_id: id, query: 'q', category: 'info',
  scores: scores.map(s => ({ ...s, type: 'code' as const })),
  result: {
    task_id: id, intent: 'info', path: 'linear', answer: '', cited_sources: [],
    tool_calls: [], duration_ms: 100, cost_usd: 0.001, ttft_ms: 50,
  },
})

describe('formatTable', () => {
  it('renders a table with one row per task and one column per grader', () => {
    const rows = [
      sc('a', [{ grader: 'intent_correct', pass: true }, { grader: 'must_contain', pass: false }]),
      sc('b', [{ grader: 'intent_correct', pass: true }, { grader: 'must_contain', pass: true }]),
    ]
    const out = formatTable(rows)
    expect(out).toContain('task_id')
    expect(out).toContain('intent_correct')
    expect(out).toContain('must_contain')
    expect(out).toContain('a')
    expect(out).toContain('b')
    // 'a' fails must_contain; expect an 'X' or 'FAIL' marker
    expect(out.match(/FAIL/g)?.length ?? 0).toBeGreaterThan(0)
  })
})

describe('computeDelta', () => {
  it('reports per-cell movement vs baseline', () => {
    const baseline = [sc('a', [{ grader: 'g1', pass: false }, { grader: 'g2', pass: true }])]
    const current  = [sc('a', [{ grader: 'g1', pass: true  }, { grader: 'g2', pass: false }])]
    const diff = computeDelta(current, baseline)
    expect(diff).toContain('a')
    expect(diff).toContain('g1')
    expect(diff).toContain('FAIL -> PASS')
    expect(diff).toContain('PASS -> FAIL')
  })
})
