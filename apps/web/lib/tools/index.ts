// Tool registry. The agent loop iterates TOOLS to render Anthropic tool
// definitions (name + description + jsonSchema), and looks up by name when
// handling a tool_use block.

import { z } from "zod";
import { searchCorpusTool } from "./search-corpus";
import { queryMerchantsTool } from "./query-merchants";
import { findNearbyMerchantsTool } from "./nearby-merchants";
import { queryEventsTool } from "./query-events";
import { getWeatherTool } from "./weather";
import { getTidesTool } from "./tides";
import { bookTableTool } from "./book-table";

export interface JsonSchema {
  type: "object";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  properties?: Record<string, any>;
  required?: string[];
}

export interface RetrievedChunkExcerpt {
  source_id: string;
  content_excerpt: string;
}

// Phase 7 Task 5: per-request context threaded into the tool. Currently
// only carries the marker nonce that search_corpus needs to wrap its
// retrieved chunks with -- but the shape is generic so future per-request
// context (e.g. user IP for rate-limit-aware tools, town_id for the
// multi-tenant work in Wave 3) can ride on the same envelope without
// another signature change.
export interface ToolRunContext {
  markerNonce: string;
}

export interface ToolDefinition<TInput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  jsonSchema: JsonSchema;
  run: (input: TInput, ctx: ToolRunContext) => Promise<string>;
  citedSources?: (output: string) => string[];
  // Phase 6 Task 3: optional hook for tools that pull corpus content the
  // judge needs to see (e.g. search_corpus). Returns structured chunks the
  // agent loop forwards as AgentResult.retrievedChunks for the eval judge.
  // Phase 7 Task 5: takes the request nonce so the parser can match the
  // request-bound markers and not be tricked by counterfeit ones.
  retrievedChunks?: (
    output: string,
    ctx: ToolRunContext,
  ) => RetrievedChunkExcerpt[];
}

export const TOOLS: ToolDefinition[] = [
  searchCorpusTool as unknown as ToolDefinition,
  queryMerchantsTool as unknown as ToolDefinition,
  findNearbyMerchantsTool as unknown as ToolDefinition,
  queryEventsTool as unknown as ToolDefinition,
  getWeatherTool as unknown as ToolDefinition,
  getTidesTool as unknown as ToolDefinition,
  bookTableTool as unknown as ToolDefinition,
];

export const TOOL_BY_NAME: Record<string, ToolDefinition> = Object.fromEntries(
  TOOLS.map((t) => [t.name, t]),
);
