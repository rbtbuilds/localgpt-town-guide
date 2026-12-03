// packages/evals/src/graders/judge.ts
import Anthropic from '@anthropic-ai/sdk'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { z } from 'zod'
import type { GraderResult, Result, Task } from '../types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RUBRIC_PATH = path.resolve(__dirname, '..', '..', 'prompts', 'judge.md')

const judgeSchema = z.object({
  helpful: z.number().int().min(1).max(5),
  factual: z.number().int().min(1).max(5),
  on_topic: z.number().int().min(1).max(5),
  tone_appropriate: z.number().int().min(1).max(5),
  hallucinated: z.boolean(),
  reason: z.string(),
})
export type JudgeVerdict = z.infer<typeof judgeSchema>

let cachedRubric: string | null = null
async function getRubric(): Promise<string> {
  if (cachedRubric) return cachedRubric
  cachedRubric = await readFile(RUBRIC_PATH, 'utf-8')
  return cachedRubric
}

const client = new Anthropic()

/**
 * One judge call per task. Returns a typed verdict. One verdict fans out into
 * multiple GraderResult columns via judgeToGraderResults (not a cache -- a fan-out).
 */
export async function runJudge(task: Task, result: Result): Promise<JudgeVerdict> {
  // On runner errors we skip the judge: hallucinated=false because there is no answer
  // to hallucinate from. The 1-5 graders fail (score 1) which is the right floor signal.
  if (result.intent === 'error') {
    return { helpful: 1, factual: 1, on_topic: 1, tone_appropriate: 1, hallucinated: false, reason: 'runner errored -- judge skipped' }
  }
  const rubric = await getRubric()
  // Phase 6 Task 3: forward retrieved chunks so factual + hallucinated are
  // scored against actual context (not the question + answer alone).
  const retrieved = result.retrieved_chunks ?? []
  const context = retrieved.length > 0
    ? retrieved.map(c => `[${c.source_id}] ${c.content_excerpt}`).join('\n\n')
    : '(no chunks retrieved)'
  // The judge is a stochastic LLM call: occasionally it returns malformed or
  // schema-incomplete JSON. Retry once before surfacing the error so a single
  // flaky reply does not become a judge_error row (or, pre-hardening, crash the
  // batch). The caller (scoreTask) still catches a persistent failure.
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await client.messages.create({
        model: 'claude-opus-4-7',
        max_tokens: 512,
        system: rubric,
        messages: [
          {
            role: 'user',
            content:
              `QUESTION: ${task.query}\n\n` +
              `ANSWER: ${result.answer}\n\n` +
              `RETRIEVED_CONTEXT:\n${context}`,
          },
        ],
      })
      const text = response.content.find(b => b.type === 'text')?.text ?? '{}'
      return judgeSchema.parse(JSON.parse(extractJsonObject(text)))
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('judge failed to return a valid verdict')
}

/**
 * Extracts the first balanced JSON object substring from arbitrary model text.
 * Handles: bare JSON, ```json fenced JSON, JSON-with-preamble. Does not handle
 * arrays at the top level (the judge schema is an object).
 */
function extractJsonObject(text: string): string {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) return '{}'
  return text.slice(start, end + 1)
}

export function judgeToGraderResults(verdict: JudgeVerdict): GraderResult[] {
  return [
    { grader: 'helpful', type: 'llm', pass: verdict.helpful >= 3, score: verdict.helpful, reason: verdict.reason },
    { grader: 'factual', type: 'llm', pass: verdict.factual >= 3, score: verdict.factual, reason: verdict.reason },
    { grader: 'on_topic', type: 'llm', pass: verdict.on_topic >= 3, score: verdict.on_topic, reason: verdict.reason },
    { grader: 'tone_appropriate', type: 'llm', pass: verdict.tone_appropriate >= 3, score: verdict.tone_appropriate, reason: verdict.reason },
    { grader: 'hallucinated', type: 'llm', pass: verdict.hallucinated === false, reason: verdict.reason },
  ]
}
