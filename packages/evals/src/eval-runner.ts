// packages/evals/src/eval-runner.ts
import { writeFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTasks } from './tasks.js'
import { runMockLocalGPT } from './runner-mock.js'
import { runRealLocalGPT } from './runner-real.js'
import { scoreTask } from './score.js'
import { formatTable, computeDelta } from './scorecard.js'
import type { RunMetadata, TaskScorecard } from './types.js'

// Runner switch: EVAL_RUNNER=mock falls back to the Phase 0 deterministic
// failing runner; anything else (default) hits /api/ask via runner-real.
const RUNNER =
  (process.env.EVAL_RUNNER ?? 'real') === 'mock' ? runMockLocalGPT : runRealLocalGPT
const RUNNER_NAME = RUNNER === runMockLocalGPT ? 'mock' : 'real'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RUNS_DIR = path.resolve(__dirname, '..', 'runs-batch')

function parseArgs(argv: string[]): { baseline?: string; skipJudge: boolean; round: string; tasksPath?: string } {
  const out: { baseline?: string; skipJudge: boolean; round: string; tasksPath?: string } = {
    skipJudge: false,
    round: process.env.EVAL_ROUND ?? 'R0',
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--baseline' && argv[i + 1]) { out.baseline = argv[i + 1]; i++ }
    if (argv[i] === '--skip-judge') out.skipJudge = true
    if (argv[i] === '--round' && argv[i + 1]) {
      const r = argv[i + 1]
      if (r) out.round = r
      i++
    }
    // Phase 6 Task 5: optional --tasks <path> to swap the task file
    // (e.g. tasks-redteam.json). Path is resolved relative to the evals
    // package root by loadTasks().
    if (argv[i] === '--tasks' && argv[i + 1]) {
      const p = argv[i + 1]
      if (p) out.tasksPath = p
      i++
    }
  }
  return out
}

function makeRunId(round: string): string {
  const d = new Date()
  const stamp = d.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `${stamp}-${round}`
}

async function loadBaselineScorecards(baselinePath: string): Promise<TaskScorecard[]> {
  const file = path.join(baselinePath, 'scorecards.json')
  const raw = await readFile(file, 'utf-8')
  return JSON.parse(raw) as TaskScorecard[]
}

async function main(): Promise<void> {
  const { baseline, skipJudge, round, tasksPath } = parseArgs(process.argv.slice(2))
  const runId = makeRunId(round)
  const runDir = path.join(RUNS_DIR, runId)
  await mkdir(runDir, { recursive: true })

  const startedAt = new Date().toISOString()
  // Resolve --tasks against the evals package root (one level up from src/).
  // Absolute paths pass through unchanged.
  const resolvedTasksPath = tasksPath
    ? path.isAbsolute(tasksPath)
      ? tasksPath
      : path.resolve(__dirname, '..', tasksPath)
    : undefined
  const tasks = resolvedTasksPath ? await loadTasks(resolvedTasksPath) : await loadTasks()
  console.log(`[evals] ${round}: ${tasks.length} tasks, judge=${skipJudge ? 'off' : 'on'}, runner=${RUNNER_NAME}, baseline=${baseline ?? 'none'}, tasks=${resolvedTasksPath ?? 'default'}`)

  const scorecards: TaskScorecard[] = []
  for (const task of tasks) {
    console.log(`[evals] running ${task.id} -- "${task.query}"`)
    const result = await RUNNER(task)
    const scores = await scoreTask(task, result, skipJudge)
    scorecards.push({
      task_id: task.id,
      query: task.query,
      category: task.category,
      scores,
      result,
    })
  }

  // Write outputs
  await writeFile(path.join(runDir, 'scorecards.json'), JSON.stringify(scorecards, null, 2))
  await writeFile(path.join(runDir, 'SCORECARDS.txt'), formatTable(scorecards))

  if (baseline) {
    const baselineRows = await loadBaselineScorecards(baseline)
    await writeFile(path.join(runDir, 'DIFF.md'), computeDelta(scorecards, baselineRows))
  }

  const metadata: RunMetadata = {
    run_id: runId,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    task_count: tasks.length,
    runner_name: RUNNER_NAME,
    ...(baseline ? { baseline } : {}),
  }
  await writeFile(path.join(runDir, 'metadata.json'), JSON.stringify(metadata, null, 2))

  console.log(`[evals] wrote ${runDir}`)
}

main().catch(err => { console.error(err); process.exit(1) })
