// LocalGPT server-side telemetry: PostHog `localgpt_query` event + a span
// helper. Used from /api/ask after each path resolves so PostHog
// dashboards can show cost-per-query, TTFT, cache hit rates, and guardrail
// rejection rate (spec sec.8).
//
// Server-side capture uses posthog-node. flushAt: 1 ensures each event posts
// immediately -- serverless functions terminate fast so batching would lose
// events. With NEXT_PUBLIC_POSTHOG_KEY unset nothing is sent.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.8.

import { after } from "next/server";
import { PostHog } from "posthog-node";
import { costUsd, type UsageLike } from "./agent";

let _posthog: PostHog | null = null;
function getPostHog(): PostHog | null {
  if (_posthog) return _posthog;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return null;
  _posthog = new PostHog(key, {
    host:
      process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com",
    flushAt: 1,
    flushInterval: 0,
  });
  return _posthog;
}

export interface AskTelemetryRetrieval {
  candidates_returned: number;
  reranked_count: number;
  sources_used: string[];
}

export interface AskTelemetryToolCall {
  name: string;
  duration_ms: number;
  success: boolean;
}

export interface AskTelemetryCacheHits {
  semantic: boolean;
  // null = not measured (e.g. linear streaming path where we don't see
  // Sonnet usage in the route). 0 = measured and zero. Dashboards should
  // filter null before averaging.
  prompt_cache_tokens: number | null;
  http: boolean;
  embedding: boolean;
  tool_result: boolean;
}

export interface AskTelemetryGuardrail {
  input_verdict: string;
  output_verdict?: string;
}

export interface AskTelemetry {
  query_hash: string;
  intent: string;
  path: string;
  retrieval?: AskTelemetryRetrieval;
  tool_calls: AskTelemetryToolCall[];
  cache_hits: AskTelemetryCacheHits;
  guardrail: AskTelemetryGuardrail;
  // null = not measured (e.g. linear streaming path doesn't see Sonnet
  // usage in the route). Dashboards must filter null before summing.
  total_cost_usd: number | null;
  total_duration_ms: number;
  ttft_ms: number | null;
  // Phase 4: sponsored card surface counters. Optional + backwards-compat;
  // older paths (rejected, ambiguous, semantic-cache hit) omit them.
  sponsored_cards_shown?: number;
  sponsored_merchant_ids?: string[];
}

export function captureAsk(
  distinctId: string,
  t: AskTelemetry,
): void {
  // Defer past response-send so the synchronous PostHog HTTP POST does NOT
  // add to TTFT on the linear streaming path (Vercel keeps the lambda
  // alive for `after()` work). Telemetry must NEVER break the request, so
  // both capture + flush errors are swallowed.
  after(async () => {
    const ph = getPostHog();
    if (!ph) return;
    try {
      ph.capture({
        distinctId,
        event: "localgpt_query",
        properties: t as unknown as Record<string, unknown>,
      });
      await ph.flush();
    } catch {
      // best-effort -- never propagate telemetry failures to the user
    }
  });
}

// Span hook around each pipeline stage ('localgpt.agent.run' etc.). The
// original deployment reported these to Sentry; this repo ships no tracing
// backend, so it only runs the stage. Wire a tracer in here to get spans back.
export async function withSpan<T>(
  _name: string,
  fn: () => Promise<T>,
): Promise<T> {
  return fn();
}

// No-op: captureAsk now defers + flushes via after(). Kept as an export so
// route.ts callsites remain valid until the next cleanup pass.
export async function flush(): Promise<void> {
  return;
}

// Phase 6 Task 4: linear-path stream-tap. Sonnet usage is only known when
// the stream finishes -- which is *after* the route has returned. We pass
// the partial telemetry into the stream's onFinish callback and call this
// helper to late-populate total_cost_usd + prompt_cache_tokens, replacing
// the Phase 3 nulls. Audit: closes the "we know we don't know" gap.
//
// Phase 7 Task 1: also accepts duration overrides so the linear-path
// total_duration_ms + ttft_ms are measured at stream completion (true
// end-to-end) rather than at route-handler entry (which only timed the
// stream construction, not the stream itself).
export function applyUsageToTelemetry(
  t: AskTelemetry,
  usage: UsageLike,
  overrides?: { total_duration_ms?: number; ttft_ms?: number | null },
): AskTelemetry {
  return {
    ...t,
    total_cost_usd: costUsd(usage),
    cache_hits: {
      ...t.cache_hits,
      prompt_cache_tokens: usage.cache_read_input_tokens ?? 0,
    },
    ...(overrides?.total_duration_ms !== undefined
      ? { total_duration_ms: overrides.total_duration_ms }
      : {}),
    ...(overrides?.ttft_ms !== undefined ? { ttft_ms: overrides.ttft_ms } : {}),
  };
}
