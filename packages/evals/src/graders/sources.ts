// packages/evals/src/graders/sources.ts
import type { GraderResult, Result, Task } from '../types.js'

export function citedExpectedSource(task: Task, result: Result): GraderResult {
  const expected = task.expected_sources
  if (!expected || expected.length === 0) {
    return { grader: 'cited_expected_source', type: 'code', pass: true, reason: 'n/a (no expected_sources)' }
  }
  const hit = expected.some(exp => {
    if (exp.endsWith(':any')) {
      const prefix = exp.slice(0, -3) // "merchant:" / "guide:" / "event:"
      return result.cited_sources.some(c => c.startsWith(prefix))
    }
    return result.cited_sources.includes(exp)
  })
  return {
    grader: 'cited_expected_source',
    type: 'code',
    pass: hit,
    reason: hit ? undefined : `none of [${expected.join(', ')}] in cited [${result.cited_sources.join(', ')}]`,
  }
}
