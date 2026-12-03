// packages/evals/src/scorecard.ts
import type { TaskScorecard } from './types.js'

function uniqueGraders(rows: TaskScorecard[]): string[] {
  const set = new Set<string>()
  for (const row of rows) for (const s of row.scores) set.add(s.grader)
  return Array.from(set)
}

function cell(row: TaskScorecard, grader: string): 'PASS' | 'FAIL' | '-' {
  const s = row.scores.find(x => x.grader === grader)
  if (!s) return '-'
  return s.pass ? 'PASS' : 'FAIL'
}

export function formatTable(rows: TaskScorecard[]): string {
  const graders = uniqueGraders(rows)
  const header = ['task_id', 'category', ...graders].join(' | ')
  const sep = ['---', '---', ...graders.map(() => '---')].join(' | ')
  const body = rows.map(r =>
    [r.task_id, r.category, ...graders.map(g => cell(r, g))].join(' | ')
  )
  // Footer: per-grader pass rate
  const totals = graders.map(g => {
    const considered = rows.filter(r => r.scores.some(s => s.grader === g))
    const passed = considered.filter(r => cell(r, g) === 'PASS').length
    return considered.length === 0 ? '-' : `${passed}/${considered.length}`
  })
  const footer = ['TOTAL', '', ...totals].join(' | ')
  return [header, sep, ...body, '', footer].join('\n')
}

export function computeDelta(current: TaskScorecard[], baseline: TaskScorecard[]): string {
  const baseIdx = new Map(baseline.map(r => [r.task_id, r]))
  const lines: string[] = ['# Delta vs baseline', '']
  for (const cur of current) {
    const base = baseIdx.get(cur.task_id)
    if (!base) {
      lines.push(`- **${cur.task_id}** (new task) -- no baseline`)
      continue
    }
    const movements: string[] = []
    for (const s of cur.scores) {
      const b = base.scores.find(x => x.grader === s.grader)
      if (!b) continue
      if (s.pass !== b.pass) {
        movements.push(`  - ${s.grader}: ${b.pass ? 'PASS' : 'FAIL'} -> ${s.pass ? 'PASS' : 'FAIL'}`)
      }
    }
    if (movements.length > 0) {
      lines.push(`- **${cur.task_id}** (${cur.query})`)
      lines.push(...movements)
    }
  }
  if (lines.length === 2) lines.push('_No cell movements vs baseline._')
  return lines.join('\n')
}
