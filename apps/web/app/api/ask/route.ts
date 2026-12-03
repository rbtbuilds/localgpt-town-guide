// LocalGPT /api/ask -- Phase 3 router: Haiku-classify -> linear RAG OR Sonnet
// agent loop, wrapped in 3-layer Haiku guardrails, with the full 5-layer
// cache stack + telemetry on every exit.
//
// Response shapes (unchanged from Phase 2):
//   linear path  -- text-stream body with sources in X-LocalGPT-Sources header
//                   (AI SDK v6 toTextStreamResponse; matches Phase 1 client)
//   agent path   -- JSON { intent, path, answer, sources, tool_calls, cost_usd }
//   ambiguous    -- JSON { ambiguous: true, intent, path, answer, sources }
//   rejected     -- JSON { rejected: true, reason, answer, intent, path, sources }
//   semantic-cache hit (linear info) -- text-stream of the cached answer with
//                   X-LocalGPT-Semantic-Cache: hit
//   semantic-cache hit (agent action) -- JSON matching the original agent
//                   shape with cache_hits.semantic = true
//
// runtime=nodejs because the agent loop and Haiku guardrails use the bare
// @anthropic-ai/sdk (not Edge-friendly) and the Voyage SDK in retrieve()
// pulls in node-fetch.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.2, sec.4, sec.5, sec.7, sec.8.

import crypto from "node:crypto";
import { after } from "next/server";
import { anthropic } from "@ai-sdk/anthropic";
import { streamText } from "ai";
import { LOCALGPT_SYSTEM_PROMPT } from "@/lib/prompts/localgpt-system";
import { retrieve, formatChunksForPrompt } from "@/lib/rag";
import { generateMarkerNonce } from "@/lib/retrieved-markers";
import { classifyIntent } from "@/lib/router";
import { runAgent } from "@/lib/agent";
import { parseHistory, type AskMessage } from "@/lib/ask/history";
import { inputGuardrail } from "@/lib/guardrails/input";
import { outputGuardrail } from "@/lib/guardrails/output";
import {
  semanticLookup,
  semanticStore,
  ttlForIntent,
  type SemCacheSource,
} from "@/lib/semantic-cache";
import {
  applyUsageToTelemetry,
  captureAsk,
  flush as flushTelemetry,
  withSpan,
  type AskTelemetry,
} from "@/lib/telemetry";
import {
  checkRateLimit,
  dailyKillSwitchActive,
  recordCost,
} from "@/lib/budget";
import { surfaceSponsoredCards, type SponsoredCard } from "@/lib/sponsored";
import { supabaseService } from "@/lib/supabase/server";
import { isDemoMode } from "@/lib/env";
import { demoStreamResponse } from "@/lib/demo-responses";

export const runtime = "nodejs";
export const maxDuration = 60;

interface AskBody {
  query?: string;
  // Prior conversation turns (the NEW message is sent separately as `query`).
  // Enables follow-ups like the postcode reply in the location-clarification
  // flow. Sanitised + capped by parseHistory before use.
  messages?: AskMessage[];
}

// parseHistory lives in lib/ask/history.ts: Next.js route modules may only
// export route fields, and the test suite imports it directly.

// Bug 1c: enrich source chips with the real merchant name. Source ids look
// like "merchant:<slug>" / "guide:<slug>" / "event:<slug>"; only merchant:
// ids resolve to a name. Batch-look-up names by slug from the canonical
// merchants table (same data source the sponsored cards use). Soft-fail to
// an empty map on any error -- the answer path must never break on this.
async function resolveMerchantNames(
  sourceIds: string[],
): Promise<Map<string, string>> {
  const slugs = Array.from(
    new Set(
      sourceIds
        .filter((id) => id.startsWith("merchant:"))
        // Strip any "#menu-..." chunk suffix so multi-chunk merchant sources
        // (e.g. menu categories) still resolve to the merchant slug.
        .map((id) => id.split(":")[1]?.split("#")[0])
        .filter((s): s is string => Boolean(s)),
    ),
  );
  if (slugs.length === 0) return new Map();
  try {
    // NOTE: `slug` is unique per town, not globally. This is correct for the
    // current single-town (Weymouth + Portland) deployment. When phase-2 towns
    // land, scope this query by town_id (or key the map on a composite) so a
    // slug shared across towns can't resolve to the wrong merchant name.
    const { data, error } = await supabaseService()
      .from("merchants")
      .select("slug, name")
      .in("slug", slugs);
    if (error || !data) return new Map();
    return new Map(
      (data as { slug: string; name: string }[]).map((r) => [r.slug, r.name]),
    );
  } catch {
    return new Map();
  }
}

// Build the name field for a source_id using a resolved slug->name map.
function nameForSource(
  sourceId: string,
  names: Map<string, string>,
): string | null {
  if (!sourceId.startsWith("merchant:")) return null;
  const slug = sourceId.split(":")[1]?.split("#")[0];
  return (slug && names.get(slug)) ?? null;
}

function hashQuery(q: string): string {
  return crypto
    .createHash("sha256")
    .update(q.trim().toLowerCase())
    .digest("hex")
    .slice(0, 16);
}

function distinctIdFromIp(ip: string): string {
  // Hash IP so PostHog never stores the raw address.
  return `ip:${crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16)}`;
}

function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
}

export async function POST(req: Request): Promise<Response> {
  const startedAt = Date.now();
  let body: AskBody;
  try {
    body = (await req.json()) as AskBody;
  } catch {
    return Response.json({ error: "invalid json body" }, { status: 400 });
  }
  const query = body.query;
  if (typeof query !== "string" || !query.trim()) {
    return Response.json(
      { error: "query must be a non-empty string" },
      { status: 400 },
    );
  }
  if (query.length > 1000) {
    return Response.json(
      { error: "query too long (max 1000 chars)" },
      { status: 400 },
    );
  }
  // Prior turns (empty for a fresh conversation). Drives the multi-turn
  // location-clarification flow: the bot asks for a postcode, the user's reply
  // arrives as a new `query` with these turns as context.
  const history = parseHistory(body.messages);

  // Demo-mode short-circuit. When ANTHROPIC_API_KEY is absent (or DEMO_MODE
  // is set explicitly) we return a hand-curated streamed response from
  // lib/demo-responses instead of routing through guardrails + RAG + Sonnet.
  // The shape matches the real linear path (text stream + X-LocalGPT-Sources
  // header) with an extra X-LocalGPT-Demo-Mode: 1 flag the client uses to
  // render the demo banner. No telemetry / budget / cache calls fire in this
  // path -- this is a fallback for fresh deploys without keys, not a metered
  // route.
  if (isDemoMode()) {
    return demoStreamResponse(query);
  }

  const ip = clientIp(req);
  const distinctId = distinctIdFromIp(ip);
  const query_hash = hashQuery(query);

  // Phase 3 Task 7: per-IP rate-limit + daily cost kill switch. Both checks
  // happen before any LLM call so abusive traffic / out-of-budget days never
  // touch Anthropic/Voyage. Soft-fail on Redis outage: if either check
  // throws we let the request through rather than 500-out the whole route.
  let rate: Awaited<ReturnType<typeof checkRateLimit>> = { ok: true };
  try {
    rate = await checkRateLimit(ip);
  } catch {
    rate = { ok: true };
  }
  if (!rate.ok) {
    const tel: AskTelemetry = {
      query_hash,
      intent: "guardrail_reject",
      path: "rejected",
      tool_calls: [],
      cache_hits: blankCacheHits(),
      guardrail: { input_verdict: rate.reason ?? "rate_limit" },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    return Response.json(
      {
        rejected: true,
        reason: rate.reason ?? "rate_limit",
        answer: "Too many questions just now -- please try again later.",
        intent: "guardrail_reject",
        path: "rejected",
        sources: [],
      },
      { status: 429, headers: { "cache-control": "no-store" } },
    );
  }

  let killSwitch = false;
  try {
    killSwitch = await dailyKillSwitchActive();
  } catch {
    killSwitch = false;
  }
  if (killSwitch) {
    const tel: AskTelemetry = {
      query_hash,
      intent: "guardrail_reject",
      path: "rejected",
      tool_calls: [],
      cache_hits: blankCacheHits(),
      guardrail: { input_verdict: "daily_cap" },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    return Response.json(
      {
        rejected: true,
        reason: "daily_cap",
        answer: "LocalGPT is paused for the day. Please try again tomorrow.",
        intent: "guardrail_reject",
        path: "rejected",
        sources: [],
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  // Layer 1 -- input guardrail (Haiku). Fail-closed on Haiku outage: refuse
  // gracefully with a generic message rather than 500. The alternative
  // (fail-open + flag) means an injection attempt could land during a Haiku
  // outage.
  // Guard the user-supplied history turns too, not just the new query: a
  // multi-turn injection could plant the payload in a prior `user` turn and
  // pass a benign new query. Only user-role turns are attacker-controlled
  // text; assistant turns are our own prior output.
  const userTurns = history
    .filter((t) => t.role === "user")
    .map((t) => t.content);
  const guardInput = [...userTurns, query].join("\n---\n");
  let guard: Awaited<ReturnType<typeof inputGuardrail>>;
  try {
    guard = await withSpan("localgpt.guardrail.input", () =>
      inputGuardrail(guardInput),
    );
  } catch {
    const tel: AskTelemetry = {
      query_hash,
      intent: "guardrail_reject",
      path: "rejected",
      tool_calls: [],
      cache_hits: blankCacheHits(),
      guardrail: { input_verdict: "upstream_error" },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    return Response.json(
      {
        rejected: true,
        reason: "guardrail:upstream_error",
        answer:
          "Sorry -- I cannot check your question right now. Please try again in a moment.",
        intent: "guardrail_reject",
        path: "rejected",
        sources: [],
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
  if (!guard.safe) {
    const tel: AskTelemetry = {
      query_hash,
      intent: "guardrail_reject",
      path: "rejected",
      tool_calls: [],
      cache_hits: blankCacheHits(),
      guardrail: { input_verdict: guard.verdict },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    return Response.json(
      {
        rejected: true,
        reason: `guardrail:${guard.verdict}`,
        answer: "I can only help with Weymouth questions.",
        intent: "guardrail_reject",
        path: "rejected",
        sources: [],
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  // Phase 3 Task 3+: semantic cache lookup. Threshold + intent-aware TTL are
  // owned inside lib/semantic-cache. Lookup happens AFTER input guardrail
  // (we don't want to serve a cached answer to a query an updated guardrail
  // would now reject).
  let semHit: Awaited<ReturnType<typeof semanticLookup>> = null;
  // Skip the semantic cache for follow-ups: it is keyed on the bare query, so a
  // context-dependent turn (e.g. a postcode reply) must never hit a cached
  // single-turn answer.
  if (history.length === 0) {
    try {
      semHit = await withSpan("localgpt.cache.semantic.lookup", () =>
        semanticLookup(query),
      );
    } catch {
      semHit = null;
    }
  }
  if (semHit) {
    const sources = semHit.sources;
    const cacheHits = blankCacheHits();
    cacheHits.semantic = true;
    const tel: AskTelemetry = {
      query_hash,
      intent: semHit.intent,
      path: semHit.path,
      retrieval: undefined,
      tool_calls: [],
      cache_hits: cacheHits,
      guardrail: { input_verdict: guard.verdict },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: 0,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    if (semHit.path === "linear") {
      return new Response(semHit.answer, {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "X-LocalGPT-Sources": JSON.stringify(sources),
          "X-LocalGPT-Intent": semHit.intent,
          "X-LocalGPT-Path": "linear",
          "X-LocalGPT-Semantic-Cache": "hit",
          "cache-control": "public, s-maxage=60, stale-while-revalidate=120",
        },
      });
    }
    return Response.json(
      {
        intent: semHit.intent,
        path: semHit.path,
        answer: semHit.answer,
        sources,
        tool_calls: [],
        cost_usd: 0,
        cache_hits: { semantic: true },
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  // Intent router (Haiku). Fail-open to linear path on outage: it has RAG
  // grounding + the system prompt's refusal rules + citation_enforced
  // eval-time backstop, which is safer than defaulting to the agent loop.
  let intent: Awaited<ReturnType<typeof classifyIntent>>;
  if (history.length > 0) {
    // A follow-up in an in-progress conversation (e.g. the postcode reply in
    // the location-clarification flow) goes to the agent path so the tools and
    // history are available. A bare postcode is otherwise hard to route.
    // INVARIANT: parseHistory degrades ANY invalid/malformed history to [], so
    // history.length > 0 here means a validated, alternating, capped history --
    // only then do we force the agent path.
    intent = "action";
  } else {
    try {
      intent = await withSpan("localgpt.router.classify", () =>
        classifyIntent(query),
      );
    } catch {
      intent = "info";
    }
  }

  if (intent === "ambiguous") {
    const tel: AskTelemetry = {
      query_hash,
      intent: "ambiguous",
      path: "rejected",
      tool_calls: [],
      cache_hits: blankCacheHits(),
      guardrail: { input_verdict: guard.verdict },
      total_cost_usd: 0,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();
    return Response.json(
      {
        ambiguous: true,
        intent: "ambiguous",
        path: "rejected",
        answer:
          "Could you tell me a bit more -- what time of day, who is going, any preferences?",
        sources: [],
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (intent === "action") {
    // Agent path. Phase 7 Task 5: per-request marker nonce travels with
    // the agent into every search_corpus tool call so the model can
    // identify counterfeit [RETRIEVED] markers planted in chunk content.
    const agentNonce = generateMarkerNonce();
    let ag: Awaited<ReturnType<typeof runAgent>>;
    try {
      ag = await withSpan("localgpt.agent.run", () =>
        runAgent(query, agentNonce, history),
      );
    } catch (err) {
      // The agent call can throw on an Anthropic outage (e.g. 529 overloaded).
      // Mirror the input-guardrail-outage branch: emit a reject event and hand
      // back a friendly body rather than letting the route 500.
      console.error("runAgent failed:", err);
      const tel: AskTelemetry = {
        query_hash,
        intent: "guardrail_reject",
        path: "rejected",
        tool_calls: [],
        cache_hits: blankCacheHits(),
        guardrail: { input_verdict: "agent_error" },
        total_cost_usd: 0,
        total_duration_ms: Date.now() - startedAt,
        ttft_ms: null,
      };
      captureAsk(distinctId, tel);
      await flushTelemetry();
      return Response.json(
        {
          rejected: true,
          reason: "agent:upstream_error",
          answer:
            "LocalGPT hit a temporary snag. Please try again in a moment.",
          intent: "guardrail_reject",
          path: "rejected",
          sources: [],
        },
        { headers: { "cache-control": "no-store" } },
      );
    }
    // Layer 3 -- output guardrail (Haiku) AND sponsored-card scorer run in
    // parallel: both are independent of each other (sponsored is decoupled
    // per spec sec.9). Soft-fail sponsored to [] on outage -- a sponsored
    // outage must never break the answer path.
    const [og, sponsored] = await Promise.all([
      withSpan("localgpt.guardrail.output", () =>
        outputGuardrail(ag.answer, ag.citedSources),
      ),
      withSpan("localgpt.sponsored.surface", () =>
        surfaceSponsoredCards(query, 2).catch(() => [] as SponsoredCard[]),
      ),
    ]);

    try {
      await recordCost(ag.costUsd);
    } catch {
      // best-effort
    }

    if (!og.safe) {
      const tel: AskTelemetry = {
        query_hash,
        intent: "action",
        path: "agent",
        tool_calls: ag.toolCalls.map((t) => ({
          name: t.name,
          duration_ms: t.duration_ms,
          success: t.success,
        })),
        cache_hits: {
          semantic: false,
          prompt_cache_tokens: ag.cacheReadInputTokens,
          http: false,
          embedding: false,
          tool_result: false,
        },
        guardrail: {
          input_verdict: guard.verdict,
          output_verdict: og.reason,
        },
        total_cost_usd: ag.costUsd,
        total_duration_ms: Date.now() - startedAt,
        ttft_ms: null,
        sponsored_cards_shown: 0,
      };
      captureAsk(distinctId, tel);
      await flushTelemetry();
      return Response.json(
        {
          rejected: true,
          reason: `output_guardrail:${og.reason}`,
          answer:
            "Sorry -- I cannot give you a confident answer on this one. Try rephrasing or check the merchant pages directly.",
          intent: "action",
          path: "agent",
          sources: [],
          sponsored: [],
        },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const agentNames = await resolveMerchantNames(ag.citedSources);
    const sources = ag.citedSources.map((s) => ({
      source_id: s,
      source_url: null as string | null,
      source_type: (s.split(":")[0] ?? null) as string | null,
      name: nameForSource(s, agentNames),
    }));

    // Semantic-cache store (action: 5min TTL) so a near-identical follow-up
    // hits the cache. Per spec sec.7 we cache only successful, guardrail-
    // passed answers. Skip multi-turn answers: they depend on prior turns, so
    // caching them under the bare query would poison single-turn lookups.
    if (history.length === 0) {
      try {
        await semanticStore(
          {
            query,
            answer: ag.answer,
            sources: sources as SemCacheSource[],
            intent: "action",
            path: "agent",
          },
          ttlForIntent("action", "agent"),
        );
      } catch {
        // best-effort
      }
    }

    const tel: AskTelemetry = {
      query_hash,
      intent: "action",
      path: "agent",
      tool_calls: ag.toolCalls.map((t) => ({
        name: t.name,
        duration_ms: t.duration_ms,
        success: t.success,
      })),
      cache_hits: {
        semantic: false,
        prompt_cache_tokens: ag.cacheReadInputTokens,
        http: false,
        embedding: false,
        tool_result: false,
      },
      guardrail: {
        input_verdict: guard.verdict,
        output_verdict: og.reason ?? "safe",
      },
      total_cost_usd: ag.costUsd,
      total_duration_ms: Date.now() - startedAt,
      ttft_ms: null,
      sponsored_cards_shown: sponsored.length,
      sponsored_merchant_ids: sponsored.map((s) => s.merchant_id),
    };
    captureAsk(distinctId, tel);
    await flushTelemetry();

    return Response.json(
      {
        intent: "action",
        path: "agent",
        answer: ag.answer,
        sources,
        sponsored,
        tool_calls: ag.toolCalls.map((t) => ({
          name: t.name,
          success: t.success,
          duration_ms: t.duration_ms,
        })),
        cost_usd: ag.costUsd,
        // Phase 6 Task 3: structured corpus chunks the judge needs to
        // score `factual` and `hallucinated` against. Empty for purely
        // live-data runs (query_merchants / query_events / etc.).
        retrieved_chunks: ag.retrievedChunks,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  // Linear RAG path (intent === "info")
  // Retrieval and sponsored-card surfacing run in parallel: both embed the
  // query and hit Supabase, but they're independent. Soft-fail sponsored to
  // [] on outage so an issue with the sponsored RPC never breaks /ask.
  const [chunks, sponsored] = await Promise.all([
    withSpan("localgpt.rag.retrieve", () =>
      retrieve(query, { topK: 4, candidateK: 8 }),
    ),
    withSpan("localgpt.sponsored.surface", () =>
      surfaceSponsoredCards(query, 2).catch(() => [] as SponsoredCard[]),
    ),
  ]);
  // Phase 7 Task 5: fresh per-request nonce for the [RETRIEVED <nonce>]
  // markers wrapping the RAG chunks. The model sees the nonce in the user
  // message preamble ("Marker nonce: <hex>") so it can identify counterfeit
  // markers in chunk content (which by definition use a different nonce,
  // or no nonce, or the legacy literal "[RETRIEVED CONTENT]" string).
  const markerNonce = generateMarkerNonce();
  const context = formatChunksForPrompt(chunks, markerNonce);

  const linearNames = await resolveMerchantNames(
    chunks.map((c) => c.source_id),
  );
  const sources = chunks.map((c) => ({
    source_id: c.source_id,
    source_url: c.source_url,
    source_type: c.source_type,
    name: nameForSource(c.source_id, linearNames),
  }));

  // Phase 6 Task 3: ship retrieved chunks alongside sources so the eval
  // judge can score `factual` + `hallucinated` against actual context
  // (not against the question + answer alone).
  const retrievedChunksPayload = chunks.map((c) => ({
    source_id: c.source_id,
    content_excerpt: c.content.slice(0, 400),
  }));

  // Partial telemetry built before the stream finishes. onFinish below
  // late-populates total_cost_usd + prompt_cache_tokens via
  // applyUsageToTelemetry. captureAsk fires INSIDE onFinish so we ship
  // a single event with real numbers (Phase 3 emitted a null-cost event
  // synchronously; that's the gap audit flagged).
  const baseTel: AskTelemetry = {
    query_hash,
    intent: "info",
    path: "linear",
    retrieval: {
      candidates_returned: chunks.length,
      reranked_count: chunks.length,
      sources_used: chunks.map((c) => c.source_id),
    },
    tool_calls: [],
    cache_hits: {
      semantic: false,
      prompt_cache_tokens: null,
      http: false,
      embedding: false,
      tool_result: false,
    },
    guardrail: { input_verdict: guard.verdict },
    total_cost_usd: null,
    total_duration_ms: Date.now() - startedAt,
    ttft_ms: null,
    sponsored_cards_shown: sponsored.length,
    sponsored_merchant_ids: sponsored.map((s) => s.merchant_id),
  };

  // PHASE 6 RESOLUTION sec.5: output guardrail now runs ASYNCHRONOUSLY via
  // stream.onFinish + after() -- it's a post-hoc AUDIT (PostHog event with
  // output_verdict) rather than a synchronous GATE. The user has already
  // received the streamed text; a fail-mode triggers manual review, not a
  // retraction (Phase 7 backlog: implement retraction UX). Semantic cache
  // also populates here for the next similar query. Grep: "PHASE 6 sec.5".
  //
  // Phase 7 Task 1: firstChunkAt closure captured in onChunk gives us a
  // real TTFT (Date.now() - startedAt at first text-delta) instead of
  // null. total_duration_ms is recomputed in onFinish for the same reason
  // -- the baseTel value was measured before streamText returned (route
  // entry -> stream construction), which is meaningless as a latency
  // signal. AI SDK v6 onChunk fires for many chunk types; we only flip
  // the closure on the first text-delta to match user-perceived TTFT.
  let firstChunkAt: number | null = null;
  const result = streamText({
    model: anthropic("claude-sonnet-4-6"),
    system: [
      {
        role: "system",
        content: LOCALGPT_SYSTEM_PROMPT,
        providerOptions: {
          anthropic: { cacheControl: { type: "ephemeral" } },
        },
      },
    ],
    messages: [
      {
        role: "user",
        content:
          `Marker nonce: ${markerNonce}\n\n${context}\n\nUser question: ${query}`,
      },
    ],
    onChunk: ({ chunk }) => {
      if (firstChunkAt === null && chunk.type === "text-delta") {
        firstChunkAt = Date.now();
      }
    },
    onFinish: async ({ text, totalUsage }) => {
      // AI SDK v6 LanguageModelUsage: inputTokens is the total billed
      // input count; inputTokenDetails.{noCacheTokens, cacheReadTokens,
      // cacheWriteTokens} break it down. Our internal UsageLike treats
      // input_tokens as the *uncached* count (matches the Anthropic SDK
      // shape that costUsd was written against), so we map carefully to
      // avoid double-counting cache reads.
      const inputTotal = totalUsage.inputTokens ?? 0;
      const cacheRead = totalUsage.inputTokenDetails?.cacheReadTokens ?? 0;
      const cacheWrite = totalUsage.inputTokenDetails?.cacheWriteTokens ?? 0;
      const noCache =
        totalUsage.inputTokenDetails?.noCacheTokens ??
        Math.max(0, inputTotal - cacheRead - cacheWrite);
      const richTel = applyUsageToTelemetry(
        baseTel,
        {
          input_tokens: noCache,
          output_tokens: totalUsage.outputTokens ?? 0,
          cache_read_input_tokens: cacheRead,
          cache_creation_input_tokens: cacheWrite,
        },
        {
          // Phase 7 Task 1: real end-to-end duration (route entry -> last
          // chunk delivered) and real TTFT (route entry -> first text-delta
          // observed by onChunk).
          total_duration_ms: Date.now() - startedAt,
          ttft_ms: firstChunkAt !== null ? firstChunkAt - startedAt : null,
        },
      );
      after(async () => {
        // 1. Kill-switch ledger gets the true cost
        try {
          await recordCost(richTel.total_cost_usd ?? 0);
        } catch {
          /* best-effort */
        }

        // 2. Emit the single localgpt_query event with real numbers
        captureAsk(distinctId, richTel);

        // 3. Post-hoc output guardrail (AUDIT, not gate). On unsafe we
        //    fire a second event flagged for manual review. The user
        //    already received the text -- v1 has no retraction UX
        //    (Phase 7 backlog).
        let outputSafe = false;
        try {
          const og = await outputGuardrail(
            text,
            sources.map((s) => s.source_id),
          );
          outputSafe = og.safe;
          if (!og.safe) {
            captureAsk(distinctId, {
              ...richTel,
              guardrail: {
                input_verdict: guard.verdict,
                output_verdict: og.reason,
              },
            });
          }
        } catch {
          /* best-effort audit; outputSafe stays false */
        }

        // 4. Populate the semantic cache for the next similar query, but
        //    only with an answer the output guardrail passed. The audit
        //    cannot retract this response, yet a failing or unchecked
        //    answer must not be replayed to later users from the cache.
        if (outputSafe) {
          try {
            await semanticStore(
              {
                query,
                answer: text,
                sources: sources as SemCacheSource[],
                intent: "info",
                path: "linear",
              },
              ttlForIntent("info", "linear"),
            );
          } catch {
            /* best-effort */
          }
        }
      });
    },
  });

  await flushTelemetry();

  return result.toTextStreamResponse({
    headers: {
      "X-LocalGPT-Sources": JSON.stringify(sources),
      // Phase 6 Task 3: retrieved chunks ship as a header on the linear
      // path so the eval judge can score factual / hallucinated against
      // them. Client UIs don't read this header -- it's purely for evals.
      "X-LocalGPT-Retrieved-Chunks": JSON.stringify(retrievedChunksPayload),
      // Phase 4 Task 3: sponsored cards on the linear streaming path travel
      // via header (same pattern as sources) so the client picks them up
      // before the stream completes. Empty array when nothing matched.
      "X-LocalGPT-Sponsored": JSON.stringify(sponsored),
      "X-LocalGPT-Intent": "info",
      "X-LocalGPT-Path": "linear",
      // Phase 3 Task 5: short CDN-level cache window for the info path. Spec
      // sec.7 sets HTTP response cache TTL at 60s for info, 0 for action.
      // stale-while-revalidate=120 lets the edge serve a slightly stale
      // answer while a fresh one regenerates in the background.
      "cache-control": "public, s-maxage=60, stale-while-revalidate=120",
    },
  });
}

function blankCacheHits(): AskTelemetry["cache_hits"] {
  return {
    semantic: false,
    prompt_cache_tokens: 0,
    http: false,
    embedding: false,
    tool_result: false,
  };
}
