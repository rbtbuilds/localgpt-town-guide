// packages/evals/src/tasks.ts
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { Task } from './types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_TASKS_PATH = path.resolve(__dirname, '..', 'tasks.json')

export async function loadTasks(tasksPath = DEFAULT_TASKS_PATH): Promise<Task[]> {
  const raw = await readFile(tasksPath, 'utf-8')
  const parsed = JSON.parse(raw) as Task[]
  if (!Array.isArray(parsed)) throw new Error(`tasks.json is not an array: ${tasksPath}`)
  return parsed
}
