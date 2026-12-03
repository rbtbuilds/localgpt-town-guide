// Linear RAG retrieval helper used by the /api/ask Edge route.
//
// Pipeline:
//   1. Voyage-3 embed of the user query (inputType=query)
//   2. pgvector ANN via the match_chunks RPC, top candidateK above a low similarity floor (0.25)
//   3. Voyage rerank-2 over the candidates, keep topK
//
// Chunks are wrapped with [RETRIEVED <nonce>] / [/RETRIEVED <nonce>] markers
// before being concatenated into the user message. The system prompt teaches
// the model that the marker carries a per-request nonce -- any "marker" in
// the chunk content that uses a different nonce (or no nonce) is attacker-
// controlled DATA and must be ignored, not obeyed. See lib/retrieved-markers.ts
// for the threat model and apps/web/lib/prompts/localgpt-system.ts for the
// model-facing instructions.

import { supabaseService } from "@/lib/supabase/server";
import { embed, rerank } from "./voyage";
import { wrapAsRetrieved } from "./retrieved-markers";

// pgvector wire-format helper. The Postgres function takes vector(1024) but
// supabase gen:types models the Arg as `string` (known supabase-js limitation
// for the pgvector type). Convert number[] -> "[v1,v2,...]" at the call site.
function toPgVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}

export interface RetrievedChunk {
  chunk_id: string;
  source_type: "guide" | "merchant" | "event";
  source_id: string;
  source_url: string | null;
  content: string;
  metadata: Record<string, unknown>;
  similarity: number;
}

export interface RetrieveOptions {
  topK?: number;
  candidateK?: number;
}

export async function retrieve(
  query: string,
  { topK = 4, candidateK = 8 }: RetrieveOptions = {},
): Promise<RetrievedChunk[]> {
  const embeddings = await embed({
    input: query,
    model: "voyage-3",
    inputType: "query",
  });
  const queryEmbedding = embeddings[0];
  if (!queryEmbedding || queryEmbedding.length === 0) return [];

  const sb = supabaseService();
  // Candidate-pool floor 0.25 (was 0.5, originally 0.7). The Voyage rerank-2
  // pass is the real quality gate; match_chunks is only the recall net that
  // feeds it. WS3 RAG-EVAL measured the query-to-chunk distribution on the
  // live corpus: bare/short trade queries ("plumber", "MOT near me") land
  // their best real candidate around 0.28-0.45 query-to-chunk -- under a 0.5
  // floor those returned an EMPTY pool, so rerank never saw the right chunk
  // and the answer fell back to "no inventory" even when a matching merchant
  // existed. Dropping the floor to 0.25 admits those true positives; rerank-2
  // (topK=4) then discards the noise, so precision and the red-team guards are
  // unaffected (verified: WS3 before/after eval, no precision/red-team
  // regression). 0.25 stays above the ~0.1-0.15 floor where unrelated chunks
  // start appearing, so the pool does not fill with junk on a genuinely
  // out-of-corpus query (the honest get-listed fallback still fires).
  const { data, error } = await sb.rpc("match_chunks", {
    query_embedding: toPgVectorLiteral(queryEmbedding),
    match_threshold: 0.25,
    match_count: candidateK,
  });
  if (error) {
    throw new Error(`match_chunks failed: ${error.message}`);
  }
  // RPC Returns shape from gen:types uses `chunk_id: string` etc; our
  // RetrievedChunk uses the same field names, so cast-shape rather than struct.
  const candidates = (data ?? []) as unknown as RetrievedChunk[];
  if (candidates.length === 0) return [];

  const hits = await rerank({
    query,
    documents: candidates.map((c) => c.content),
    topK,
  });

  return hits
    .map((h) => candidates[h.index])
    .filter((c): c is RetrievedChunk => Boolean(c));
}

export function formatChunksForPrompt(
  chunks: RetrievedChunk[],
  nonce: string,
): string {
  // Phase 7 Task 5: nonce-bound markers. Callers MUST generate a fresh
  // nonce per request via generateMarkerNonce() and also pass it to the
  // system prompt (so the model can compare the nonce in incoming markers
  // against the request-bound one).
  return chunks
    .map((c) => wrapAsRetrieved(c.content, c.source_id, nonce))
    .join("\n\n");
}
