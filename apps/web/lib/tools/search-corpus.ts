// search_corpus tool -- wraps the linear RAG retrieve() helper so the agent
// can pull factual context the same way the linear path does. Output is the
// same [RETRIEVED <nonce>] / [/RETRIEVED <nonce>] block format the system
// prompt understands. The nonce is supplied per request via the agent loop's
// ToolRunContext; see lib/retrieved-markers.ts for the threat model.

import { z } from "zod";
import { retrieve, formatChunksForPrompt, type RetrievedChunk } from "../rag";
import { extractRetrievedChunks } from "../retrieved-markers";
import { withToolCache } from "../tool-result-cache";
import type { ToolRunContext } from "./index";

// Phase 3 cache TTL: corpus changes nightly via ingestion; 5 min is a safe
// upper bound on staleness during a single user session.
const TTL_SECONDS = 5 * 60;

export const searchCorpusInputSchema = z.object({
  query: z.string().describe("search text -- rewritten for retrieval if helpful"),
});

export type SearchCorpusInput = z.infer<typeof searchCorpusInputSchema>;

export const searchCorpusTool = {
  name: "search_corpus" as const,
  description:
    'Search the LocalGPT corpus for facts about Weymouth -- guides, merchant descriptions, event descriptions. Use for factual questions answerable from static content. Do NOT use for "open now" / opening-hours / live availability -- use query_merchants for that. Do NOT use for "what events on date X" -- use query_events for that.',
  inputSchema: searchCorpusInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      query: {
        type: "string",
        description: "search text -- rewritten for retrieval if helpful",
      },
    },
    required: ["query"],
  },
  async run(
    { query }: SearchCorpusInput,
    ctx: ToolRunContext,
  ): Promise<string> {
    // Phase 7 Task 5: include the nonce in the cache key. Two requests with
    // different nonces must NOT share a cached marker block -- if they did,
    // we'd be replaying yesterday's nonce inside today's prompt, which is
    // exactly the predictable-marker bug we're fixing. The cache stays
    // useful per-request (same nonce, repeated tool call within the agent
    // loop) but not across requests.
    const { value } = await withToolCache(
      "search_corpus",
      { query, nonce: ctx.markerNonce },
      TTL_SECONDS,
      async () => {
        const chunks: RetrievedChunk[] = await retrieve(query, {
          topK: 4,
          candidateK: 8,
        });
        if (chunks.length === 0) return "No relevant content found.";
        return formatChunksForPrompt(chunks, ctx.markerNonce);
      },
    );
    return value;
  },
  citedSources(out: string): string[] {
    return [...out.matchAll(/\(source: ([^)]+)\)/g)]
      .map((m) => m[1])
      .filter((s): s is string => Boolean(s));
  },
  // Phase 6 Task 3 + Phase 7 Task 5: parse the formatted-prompt output back
  // into structured chunks so the agent can hand them to the eval judge.
  // The nonce-aware extractor in retrieved-markers.ts ensures a counterfeit
  // marker hidden in chunk content cannot inject a fake chunk into the
  // judge's RETRIEVED_CONTEXT field.
  retrievedChunks(
    out: string,
    ctx: ToolRunContext,
  ): Array<{ source_id: string; content_excerpt: string }> {
    return extractRetrievedChunks(out, ctx.markerNonce).map((c) => ({
      source_id: c.sourceId,
      content_excerpt: c.content.slice(0, 400),
    }));
  },
};
