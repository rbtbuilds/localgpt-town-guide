// packages/evals/src/runner-mock.ts
import type { Result, Task } from './types.js'

/**
 * Phase 0 stub. Returns a deterministic Result that fails every grader by design.
 * Phase 1 replaces this with a real runner that calls /api/ask.
 */
export async function runMockLocalGPT(task: Task): Promise<Result> {
  const started = Date.now()
  // Simulate a tiny amount of work so latency-grader has non-zero input
  await new Promise(r => setTimeout(r, 5))
  return {
    task_id: task.id,
    intent: 'error',
    path: 'error',
    answer: 'NOT IMPLEMENTED (Phase 0 mock)',
    cited_sources: [],
    tool_calls: [],
    duration_ms: Date.now() - started,
    cost_usd: 0,
    ttft_ms: null,
    error: 'phase-0 mock runner',
  }
}
