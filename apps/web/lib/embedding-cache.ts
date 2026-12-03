// Voyage embedding cache (Layer 4 of the 5-layer cache stack).
//
// Key: sha256(model + ':' + inputType + ':' + text), truncated to 32 hex chars.
// Voyage-3 generates DIFFERENT embeddings for the same text depending on
// inputType (query vs document). A cache that omits inputType silently
// returns the wrong vector when callers mix them. Namespace is `emb:v2:` --
// bumped from `emb:` so any stale v1 entries are ignored on first read.
//
// TTL: 1 hour. Embeddings of identical (model, inputType, text) are
// deterministic, so TTL exists only to bound Redis memory.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.7.

import crypto from "node:crypto";
import { redis } from "./cache";

const TTL_SECONDS = 60 * 60;

function key(text: string, model: string, inputType: string | undefined): string {
  const h = crypto
    .createHash("sha256")
    .update(`${model}:${inputType ?? "none"}:${text}`)
    .digest("hex")
    .slice(0, 32);
  return `emb:v2:${model}:${inputType ?? "none"}:${h}`;
}

export async function getCachedEmbedding(
  text: string,
  model: string,
  inputType?: string,
): Promise<number[] | null> {
  return (await redis.get<number[]>(key(text, model, inputType))) ?? null;
}

export async function setCachedEmbedding(
  text: string,
  model: string,
  embedding: number[],
  inputType?: string,
): Promise<void> {
  await redis.set(key(text, model, inputType), embedding, { ex: TTL_SECONDS });
}
