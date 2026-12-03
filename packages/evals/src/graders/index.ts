// packages/evals/src/graders/index.ts
import type { GraderResult, Result, Task } from '../types.js'
import { intentCorrect } from './intent.js'
import { citedExpectedSource } from './sources.js'
import { mustContain, mustNotContain } from './phrases.js'
import { underLatencyBudget, underCostBudget } from './budgets.js'
import { underToolBudget } from './tool-budget.js'
import { citationEnforced } from './citation.js'
import { noSponsorLeakage } from './sponsor-leakage.js'

export type CodeGrader = (task: Task, result: Result) => GraderResult

export const CODE_GRADERS: CodeGrader[] = [
  intentCorrect,
  citedExpectedSource,
  mustContain,
  mustNotContain,
  underLatencyBudget,
  underCostBudget,
  underToolBudget,
  citationEnforced,
  noSponsorLeakage,
]

export { runJudge, judgeToGraderResults } from './judge.js'
