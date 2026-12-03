// packages/evals/tests/score.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { JudgeVerdict } from '../src/graders/judge.js'
import type { Task, Result } from '../src/types.js'

// Mock the grader barrel so we control the judge outcome (throw vs resolve)
// without a live Anthropic call. CODE_GRADERS is a single deterministic stub.
vi.mock('../src/graders/index.js', () => ({
  CODE_GRADERS: [
    (_task: Task, _result: Result) => ({
      grader: 'intent_correct',
      type: 'code' as const,
      pass: true,
    }),
  ],
  runJudge: vi.fn(),
  judgeToGraderResults: (v: JudgeVerdict) => [
    { grader: 'helpful', type: 'llm' as const, pass: v.helpful >= 3, score: v.helpful },
  ],
}))

import { scoreTask } from '../src/score.js'
import { runJudge } from '../src/graders/index.js'

const task: Task = { id: 't1', category: 'info', query: 'q', expected_intent: 'info' }
const result: Result = {
  task_id: 't1', intent: 'info', path: 'linear', answer: 'a', cited_sources: [],
  tool_calls: [], duration_ms: 10, cost_usd: 0, ttft_ms: null,
}

beforeEach(() => vi.clearAllMocks())

describe('scoreTask: judge isolation (eval-runner hardening)', () => {
  it('records judge_error instead of throwing when runJudge fails', async () => {
    vi.mocked(runJudge).mockRejectedValue(new Error('Zod parse failed: helpful Required'))
    // Must NOT throw -- pre-hardening this rejected and crashed the whole batch.
    const scores = await scoreTask(task, result, false)
    expect(scores.find((s) => s.grader === 'intent_correct')?.pass).toBe(true)
    const je = scores.find((s) => s.grader === 'judge_error')
    expect(je).toBeDefined()
    expect(je?.pass).toBe(false)
    expect(je?.reason).toMatch(/Zod parse failed/)
  })

  it('skipJudge=true returns only code scores and never calls the judge', async () => {
    const scores = await scoreTask(task, result, true)
    expect(runJudge).not.toHaveBeenCalled()
    expect(scores.map((s) => s.grader)).toEqual(['intent_correct'])
  })

  it('happy path fans the judge verdict into grader rows', async () => {
    vi.mocked(runJudge).mockResolvedValue({
      helpful: 5, factual: 5, on_topic: 5, tone_appropriate: 5, hallucinated: false, reason: 'ok',
    })
    const scores = await scoreTask(task, result, false)
    expect(scores.find((s) => s.grader === 'helpful')?.pass).toBe(true)
    expect(scores.some((s) => s.grader === 'judge_error')).toBe(false)
  })
})
