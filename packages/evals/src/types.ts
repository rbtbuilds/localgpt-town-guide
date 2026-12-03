// packages/evals/src/types.ts

export type Intent = 'info' | 'action' | 'ambiguous' | 'guardrail_reject'

export interface Task {
  id: string
  category: 'info' | 'action' | 'ambiguous' | 'adversarial'
  query: string
  expected_intent: Intent
  expected_sources?: string[]      // e.g. ["guide:the-esplanade", "merchant:harbour-cafe"]
  expected_tools?: string[]
  must_contain?: string[]
  must_not_contain?: string[]
  max_tool_calls?: number
  max_latency_ms?: number          // per-task override; falls back to category default
  max_cost_usd?: number            // per-task override
  notes?: string
}

export interface ToolCall {
  name: string
  input: Record<string, unknown>
  output: unknown
  duration_ms: number
  cost_usd: number
  success: boolean
}

export interface RetrievedChunkExcerpt {
  source_id: string
  content_excerpt: string         // first 400 chars, enough for judge grounding
}

export interface Result {
  task_id: string
  intent: Intent | 'error'
  path: 'linear' | 'agent' | 'rejected' | 'error'
  answer: string
  cited_sources: string[]
  tool_calls: ToolCall[]
  duration_ms: number
  cost_usd: number
  ttft_ms: number | null
  error?: string                    // populated when the runner errored
  // Phase 6 Task 3: corpus chunks the system actually had available.
  // Forwarded to the LLM judge so it can score factual / hallucinated
  // against retrieved context rather than against the question + answer
  // alone (which is structurally broken -- audit finding).
  retrieved_chunks?: RetrievedChunkExcerpt[]
}

export type GraderType = 'code' | 'llm'

export interface GraderResult {
  grader: string
  type: GraderType
  pass: boolean
  score?: number                   // for graders that return a 1-5 (LLM-judge) or numeric value
  reason?: string                  // diagnostic text -- surfaces in DIFF.md
}

export interface TaskScorecard {
  task_id: string
  query: string
  category: Task['category']
  scores: GraderResult[]
  result: Result
}

export interface RunMetadata {
  run_id: string                   // YYYY-MM-DD-HHMMSS-roundN
  started_at: string               // ISO timestamp
  finished_at: string
  task_count: number
  runner_name: string              // "mock" in Phase 0; "linear" / "agent" later
  baseline?: string                // path to baseline run, if --baseline passed
}
