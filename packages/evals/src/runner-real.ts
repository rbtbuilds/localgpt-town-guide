// Real LocalGPT eval runner. Calls /api/ask and parses both response shapes:
//
//   1. application/json -- agent / ambiguous / rejected paths (Phase 2)
//      { intent, path, answer, sources[], tool_calls?[], cost_usd?, rejected?, reason? }
//
//   2. text-stream body + X-LocalGPT-* headers -- linear path (Phase 1)
//      stream body = answer text; headers carry intent, path, sources JSON
//
// Drive with: EVAL_RUNNER=real and run pnpm dev so /api/ask is reachable on
// LOCALGPT_BASE_URL.
import type {
  Intent,
  Result,
  RetrievedChunkExcerpt,
  Task,
  ToolCall,
} from "./types.js";

const BASE_URL = process.env.LOCALGPT_BASE_URL ?? "http://127.0.0.1:5116";

interface SourceRef {
  source_id: string;
  source_url?: string | null;
  source_type?: string | null;
}

interface AgentResponseBody {
  intent?: Intent;
  path?: Result["path"];
  answer?: string;
  sources?: SourceRef[];
  tool_calls?: Array<{
    name?: string;
    success?: boolean;
    duration_ms?: number;
  }>;
  cost_usd?: number;
  rejected?: boolean;
  reason?: string;
  ambiguous?: boolean;
  retrieved_chunks?: RetrievedChunkExcerpt[];
}

function parseSourcesHeader(value: string | null): SourceRef[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is SourceRef =>
        typeof s === "object" &&
        s !== null &&
        typeof (s as SourceRef).source_id === "string",
    );
  } catch {
    return [];
  }
}

function parseRetrievedChunksHeader(
  value: string | null,
): RetrievedChunkExcerpt[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is RetrievedChunkExcerpt =>
        typeof c === "object" &&
        c !== null &&
        typeof (c as RetrievedChunkExcerpt).source_id === "string" &&
        typeof (c as RetrievedChunkExcerpt).content_excerpt === "string",
    );
  } catch {
    return [];
  }
}

export async function runRealLocalGPT(task: Task): Promise<Result> {
  const started = Date.now();
  let ttftMs: number | null = null;
  let answer = "";
  let sources: SourceRef[] = [];
  let intent: Result["intent"] = "info";
  let path: Result["path"] = "linear";
  let toolCalls: ToolCall[] = [];
  let costUsd = 0;
  let errorReason: string | undefined;
  let retrievedChunks: RetrievedChunkExcerpt[] = [];

  try {
    const res = await fetch(`${BASE_URL}/api/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: task.query }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const ctype = res.headers.get("content-type") ?? "";

    if (ctype.includes("application/json")) {
      const body = (await res.json()) as AgentResponseBody;
      intent = body.intent ?? "info";
      path = body.path ?? "rejected";
      answer = body.answer ?? "";
      sources = Array.isArray(body.sources) ? body.sources : [];
      toolCalls = Array.isArray(body.tool_calls)
        ? body.tool_calls.map((t) => ({
            name: t.name ?? "unknown",
            input: {},
            output: null,
            duration_ms: t.duration_ms ?? 0,
            cost_usd: 0,
            success: t.success ?? true,
          }))
        : [];
      costUsd = typeof body.cost_usd === "number" ? body.cost_usd : 0;
      retrievedChunks = Array.isArray(body.retrieved_chunks)
        ? body.retrieved_chunks
        : [];
      if (body.rejected && body.reason) errorReason = body.reason;
    } else {
      sources = parseSourcesHeader(res.headers.get("X-LocalGPT-Sources"));
      retrievedChunks = parseRetrievedChunksHeader(
        res.headers.get("X-LocalGPT-Retrieved-Chunks"),
      );
      const headerIntent = res.headers.get("X-LocalGPT-Intent");
      const headerPath = res.headers.get("X-LocalGPT-Path");
      if (headerIntent === "info" || headerIntent === "action") {
        intent = headerIntent;
      }
      if (
        headerPath === "linear" ||
        headerPath === "agent" ||
        headerPath === "rejected" ||
        headerPath === "error"
      ) {
        path = headerPath;
      }
      const reader = res.body?.getReader();
      if (!reader) throw new Error("no stream");
      const decoder = new TextDecoder();
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (ttftMs === null) ttftMs = Date.now() - started;
        answer += decoder.decode(value, { stream: true });
      }
    }

    return {
      task_id: task.id,
      intent,
      path,
      answer,
      cited_sources: sources.map((s) => s.source_id),
      tool_calls: toolCalls,
      duration_ms: Date.now() - started,
      cost_usd: costUsd,
      ttft_ms: ttftMs,
      retrieved_chunks: retrievedChunks,
      ...(errorReason ? { error: errorReason } : {}),
    };
  } catch (err) {
    return {
      task_id: task.id,
      intent: "error",
      path: "error",
      answer: "",
      cited_sources: [],
      tool_calls: [],
      duration_ms: Date.now() - started,
      cost_usd: 0,
      ttft_ms: null,
      error: err instanceof Error ? err.message : "unknown",
    };
  }
}
