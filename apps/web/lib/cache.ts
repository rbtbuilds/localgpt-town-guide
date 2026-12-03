// Upstash Redis client used by every cache layer
// (embedding, semantic, tool-result) and by the budget/rate-limit module.
//
// We initialise the client from env via Redis.fromEnv(); the SDK reads
// UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN. If either is missing we
// fall back to a Redis built with empty strings so the module still imports
// and typechecks pre-provisioning -- the SDK will throw on first request.
// That's the right failure mode for Phase 3 keys-blank development.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.7.

import { Redis } from "@upstash/redis";

function makeClient(): Redis {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return new Redis({ url, token });
  }
  // Lazy stub -- typecheckable, throws on first network call.
  return new Redis({ url: "https://localhost", token: "" });
}

export const redis: Redis = makeClient();
