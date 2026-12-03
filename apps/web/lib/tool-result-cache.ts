// Tool-result cache (Layer 5 of the 5-layer cache stack).
//
// Memoises tool run() outputs keyed by sha256(JSON(input)). TTL per tool:
//   - search_corpus     5 min  (corpus changes nightly via ingestion)
//   - query_merchants   1 min  (live opening hours)
//   - query_events      5 min  (event dates rarely change intra-day)
//
// Soft-fail: on Redis outage we just run produce(). Caching is an
// optimisation, not a correctness guarantee.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.7.

import crypto from "node:crypto";
import { redis } from "./cache";

function key(tool: string, input: unknown): string {
  const h = crypto
    .createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex")
    .slice(0, 24);
  return `tool:${tool}:${h}`;
}

export async function withToolCache(
  toolName: string,
  input: unknown,
  ttlSeconds: number,
  produce: () => Promise<string>,
): Promise<{ value: string; hit: boolean }> {
  const k = key(toolName, input);
  try {
    const cached = await redis.get<string>(k);
    if (cached !== null && cached !== undefined) {
      return { value: cached, hit: true };
    }
  } catch {
    // ignore -- fall through to produce
  }
  const fresh = await produce();
  try {
    await redis.set(k, fresh, { ex: ttlSeconds });
  } catch {
    // ignore cache write failure
  }
  return { value: fresh, hit: false };
}
