// Voyage AI client wrapper used by both Linear RAG retrieval (apps/web/lib/rag.ts)
// and the ingestion job (packages/db/scripts/build-rag-index.ts -- which has its
// own local client because it runs under @localgpt/db).
//
// Models pinned:
//   - voyage-3 for both query + document embeddings (1024-dim)
//   - rerank-2 for the rerank pass
//
// API key arrives via VOYAGE_API_KEY. We fall back to an empty string so the
// module can be imported and typechecked before the key is provisioned -- the
// SDK will throw on first request, which is the right failure mode.
// voyageai@0.2.1 ships broken ESM exports (extended/index.mjs does a bare
// "../api" directory import which Node's ESM resolver rejects with
// ERR_UNSUPPORTED_DIR_IMPORT). Marking it server-external in next.config
// lets Next skip bundling, and then we resolve via createRequire so Node
// loads the package's CJS entry where the imports work.
//
// Once voyageai publishes a fix, swap back to: import { VoyageAIClient } from "voyageai";
import type { VoyageAIClient as VoyageAIClientType } from "voyageai";
import { createRequire } from "node:module";
const requireFromHere = createRequire(import.meta.url);
const { VoyageAIClient } = requireFromHere("voyageai") as {
  VoyageAIClient: typeof VoyageAIClientType;
};
import {
  getCachedEmbedding,
  setCachedEmbedding,
} from "./embedding-cache";

const client = new VoyageAIClient({ apiKey: process.env.VOYAGE_API_KEY ?? "" });

export type VoyageEmbedModel = "voyage-3" | "voyage-3-lite";
export type VoyageInputType = "query" | "document";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Bounded retry on Voyage 429 (rate limit). The RAG retrieve path embeds the
// user query on every /api/ask hit; a constrained Voyage tier (free: 3 RPM)
// can 429 under burst load (e.g. an eval batch or a traffic spike). Without
// this, a single 429 propagates out of embed() -> retrieve() -> the route's
// Promise.all and the whole answer errors. We back off and retry so a
// transient limiter blip degrades to latency, not to a failed answer. Mirrors
// the ingestion job's backoff (packages/db/scripts/build-rag-index.ts).
// Tunable via VOYAGE_EMBED_MAX_RETRIES; default 4. Non-429 errors rethrow
// immediately.
async function embedWithBackoff(
  args: Parameters<typeof client.embed>[0],
): Promise<Awaited<ReturnType<typeof client.embed>>> {
  const maxRetries = Math.max(0, Number(process.env.VOYAGE_EMBED_MAX_RETRIES ?? 4));
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.embed(args);
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 429 && attempt < maxRetries) {
        const waitMs = Math.min(30_000, 2_000 * 2 ** attempt);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
}

export interface EmbedOptions {
  input: string | string[];
  model?: VoyageEmbedModel;
  inputType?: VoyageInputType;
}

// Phase 3: embedding cache (Layer 4 of the 5-layer cache stack). Per-text
// lookup against Redis; only uncached texts are batched into a single Voyage
// call. We preserve the original return shape (number[][] indexed parallel to
// the input array) so rag.ts and ingestion call sites need no change.
//
// On Redis outage we soft-fail: cache reads/writes are wrapped in try/catch
// so a Voyage embed call still completes -- caching is an optimisation, not
// a correctness guarantee.
export async function embed({
  input,
  model = "voyage-3",
  inputType,
}: EmbedOptions): Promise<number[][]> {
  const texts = Array.isArray(input) ? input : [input];
  const out: number[][] = new Array(texts.length);
  const uncachedIdx: number[] = [];
  const uncachedTexts: string[] = [];

  for (let i = 0; i < texts.length; i++) {
    let cached: number[] | null = null;
    try {
      cached = await getCachedEmbedding(texts[i] ?? "", model, inputType);
    } catch {
      cached = null;
    }
    if (cached && cached.length > 0) {
      out[i] = cached;
    } else {
      uncachedIdx.push(i);
      uncachedTexts.push(texts[i] ?? "");
    }
  }

  if (uncachedTexts.length > 0) {
    const res = await embedWithBackoff({
      input: uncachedTexts,
      model,
      inputType,
    });
    const embeddings = (res.data ?? []).map((d) => d.embedding ?? []);
    for (let j = 0; j < uncachedIdx.length; j++) {
      const idx = uncachedIdx[j];
      const emb = embeddings[j] ?? [];
      if (idx === undefined) continue;
      out[idx] = emb;
      try {
        await setCachedEmbedding(uncachedTexts[j] ?? "", model, emb, inputType);
      } catch {
        // ignore cache write failures
      }
    }
  }

  return out;
}

export type VoyageRerankModel = "rerank-2" | "rerank-2-lite";

export interface RerankOptions {
  query: string;
  documents: string[];
  topK?: number;
  model?: VoyageRerankModel;
}

export interface RerankHit {
  index: number;
  relevance: number;
}

export async function rerank({
  query,
  documents,
  topK = 4,
  model = "rerank-2",
}: RerankOptions): Promise<RerankHit[]> {
  if (documents.length === 0) return [];
  const res = await client.rerank({ query, documents, model, topK });
  return (res.data ?? []).map((r) => ({
    index: r.index ?? 0,
    relevance: r.relevanceScore ?? 0,
  }));
}
