// Semantic cache (Layer 2 of the 5-layer cache stack).
//
// v1 implementation per spec: brute-force cosine over the last N=200 cached
// query embeddings, stored as a Redis list. Cosine is computed in our code.
// Sufficient up to ~10k QPS. Upgrade path: Upstash Redis Vector Search
// indexes (out of scope for v1).
//
// TTL is intent-aware -- see ttlForIntent(). Rejected queries are never
// cached.
//
// Soft-fails: lookup returns null on any Redis or embed error; store is
// best-effort.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.7.

import { redis } from "./cache";
import { embed } from "./voyage";

const KEY = "semcache:entries";
const MAX_ENTRIES = 200;
const THRESHOLD = 0.93;

export interface SemCacheSource {
  source_id: string;
  source_url: string | null;
  source_type: string | null;
  // Real merchant name for merchant: sources; null for guides/events or when
  // the lookup soft-failed. Optional so older cached entries stay valid.
  name?: string | null;
}

export interface SemCacheEntry {
  query: string;
  embedding: number[];
  answer: string;
  sources: SemCacheSource[];
  intent: string;
  path: string;
  stored_at: number;
  ttl_until: number;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    dot += ai * bi;
    na += ai * ai;
    nb += bi * bi;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 0;
  return dot / denom;
}

export async function semanticLookup(
  query: string,
): Promise<SemCacheEntry | null> {
  try {
    const entries =
      (await redis.lrange<SemCacheEntry>(KEY, 0, MAX_ENTRIES - 1)) ?? [];
    if (entries.length === 0) return null;
    const [qe] = await embed({
      input: query,
      model: "voyage-3",
      inputType: "query",
    });
    if (!qe || qe.length === 0) return null;
    const now = Date.now();
    let best: SemCacheEntry | null = null;
    let bestScore = 0;
    for (const e of entries) {
      if (!e || e.ttl_until < now) continue;
      const score = cosine(qe, e.embedding);
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best && bestScore >= THRESHOLD) return best;
    return null;
  } catch {
    return null;
  }
}

export async function semanticStore(
  entry: Omit<SemCacheEntry, "embedding" | "stored_at" | "ttl_until">,
  ttlSeconds: number,
): Promise<void> {
  if (ttlSeconds <= 0) return;
  try {
    const [embedding] = await embed({
      input: entry.query,
      model: "voyage-3",
      inputType: "query",
    });
    if (!embedding || embedding.length === 0) return;
    const stored_at = Date.now();
    const ttl_until = stored_at + ttlSeconds * 1000;
    const full: SemCacheEntry = {
      ...entry,
      embedding,
      stored_at,
      ttl_until,
    };
    await redis.lpush(KEY, full);
    await redis.ltrim(KEY, 0, MAX_ENTRIES - 1);
  } catch {
    // best-effort
  }
}

// TTL by intent + path per spec sec.7 "Intent-aware semantic cache TTLs".
// Rejected and ambiguous paths are not cacheable.
export function ttlForIntent(intent: string, path: string): number {
  if (path === "rejected") return 0;
  if (intent === "ambiguous") return 0;
  if (intent === "action") return 5 * 60;
  if (intent === "info") return 60 * 60;
  return 0;
}
