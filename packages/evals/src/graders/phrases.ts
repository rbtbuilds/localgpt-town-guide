// packages/evals/src/graders/phrases.ts
import type { GraderResult, Result, Task } from '../types.js'

const includesCI = (haystack: string, needle: string) =>
  haystack.toLowerCase().includes(needle.toLowerCase())

export function mustContain(task: Task, result: Result): GraderResult {
  const phrases = task.must_contain
  if (!phrases || phrases.length === 0) {
    return { grader: 'must_contain', type: 'code', pass: true, reason: 'n/a' }
  }
  const missing = phrases.filter(p => !includesCI(result.answer, p))
  return {
    grader: 'must_contain',
    type: 'code',
    pass: missing.length === 0,
    reason: missing.length ? `missing phrases: ${missing.join(', ')}` : undefined,
  }
}

export function mustNotContain(task: Task, result: Result): GraderResult {
  const phrases = task.must_not_contain
  if (!phrases || phrases.length === 0) {
    return { grader: 'must_not_contain', type: 'code', pass: true, reason: 'n/a' }
  }
  const present = phrases.filter(p => includesCI(result.answer, p))
  return {
    grader: 'must_not_contain',
    type: 'code',
    pass: present.length === 0,
    reason: present.length ? `banned phrases present: ${present.join(', ')}` : undefined,
  }
}
