// Agent loop -- the 'action' path. Sonnet 4.6 reasons with the three tools
// (search_corpus, query_merchants, query_events), bounded by MAX_STEPS and
// BUDGET_USD per spec sec.4.
//
// If we hit either cap without an end_turn we force a close: ask the model
// to summarise the best answer it can give from tool results so far.
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4.

import Anthropic from "@anthropic-ai/sdk";
import { LOCALGPT_SYSTEM_PROMPT } from "./prompts/localgpt-system";
import {
  TOOLS,
  TOOL_BY_NAME,
  type RetrievedChunkExcerpt,
  type ToolRunContext,
} from "./tools";

// Lazy so the module can be imported in unit tests (and any no-key context)
// without constructing the SDK client at import time.
let _client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_client) _client = new Anthropic();
  return _client;
}

const MAX_STEPS = 5;
const BUDGET_USD = 0.05;

// Honest fallback when the agent loop ends with no usable answer (empty
// salvage on an unexpected stop_reason, or a cap fired with no partial text).
// Kept as a single constant so the route + telemetry can recognise it.
const FALLBACK_MESSAGE =
  "Sorry, I couldn't put together an answer for that just now. " +
  "Try rephrasing or asking something more specific.";

// Rough cost calc from Sonnet 4.6 pricing -- $3 / Mtok input, $15 / Mtok output,
// $0.30 / Mtok cache-read, $3.75 / Mtok cache-write. Approximate; tightened in
// Phase 3 when PostHog billing data is wired.
//
// Per Anthropic API: usage.input_tokens is the *uncached* input count
// (already net of cache_read + cache_creation). Adding cache_read and
// cache_creation back gives total input tokens billed. Earlier code
// subtracted them, which is a double-deduction -- budget cap would never
// trip with caching warm.
export interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export function costUsd(usage: UsageLike): number {
  const inN = usage.input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const out = usage.output_tokens ?? 0;
  return (inN * 3 + cacheWrite * 3.75 + cacheRead * 0.3 + out * 15) / 1_000_000;
}

export interface AgentToolCall {
  name: string;
  input: unknown;
  output: string;
  duration_ms: number;
  success: boolean;
}

export interface AgentResult {
  answer: string;
  toolCalls: AgentToolCall[];
  citedSources: string[];
  costUsd: number;
  steps: number;
  stopReason: "end_turn" | "budget_cap" | "step_cap";
  // Phase 3 Task 5: Anthropic prompt-cache usage across all turns in this
  // agent run. A hit-rate of 0 across consecutive same-prompt requests means
  // cache_control on the system block is not landing -- treat as a bug.
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  // Phase 6 Task 3: structured corpus chunks pulled during the run
  // (search_corpus tool calls only -- live-data tools return live rows,
  // not chunks). Forwarded to the eval judge so it can score `factual`
  // and `hallucinated` against actual retrieved context.
  retrievedChunks: RetrievedChunkExcerpt[];
}

// A prior conversation turn, forwarded from the client so the agent remembers
// context across requests (e.g. it asked for a postcode last turn). Capped and
// sanitised at the route boundary.
export interface AgentTurn {
  role: "user" | "assistant";
  content: string;
}

// Pure: seed the model's message list with prior turns, then the new user query
// (the new query carries the marker nonce; prior turns are passed verbatim).
export function buildAgentMessages(
  history: AgentTurn[],
  userQuery: string,
  markerNonce: string,
): Anthropic.MessageParam[] {
  return [
    ...history.map(
      (t): Anthropic.MessageParam => ({ role: t.role, content: t.content }),
    ),
    { role: "user", content: `Marker nonce: ${markerNonce}\n\n${userQuery}` },
  ];
}

export async function runAgent(
  userQuery: string,
  markerNonce: string,
  history: AgentTurn[] = [],
): Promise<AgentResult> {
  // Phase 7 Task 5: the marker nonce travels with every tool call so the
  // search_corpus tool can wrap (and the response-parser can unwrap) the
  // retrieved-content markers using the same per-request token. The user
  // message is prefixed with the nonce so the model can compare it against
  // the marker pattern from the system prompt.
  const ctx: ToolRunContext = { markerNonce };
  const messages: Anthropic.MessageParam[] = buildAgentMessages(
    history,
    userQuery,
    markerNonce,
  );
  const toolCalls: AgentToolCall[] = [];
  const citedSources = new Set<string>();
  const retrievedChunks: RetrievedChunkExcerpt[] = [];
  let steps = 0;
  let spent = 0;
  let answer = "";
  let stopReason: AgentResult["stopReason"] = "end_turn";

  // Build the Anthropic tool definitions once per call. cache_control on the
  // last tool lets Anthropic cache the tool registry too.
  const toolDefs: Anthropic.Tool[] = TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.jsonSchema as Anthropic.Tool.InputSchema,
  }));

  let totalCacheReadTokens = 0;
  let totalCacheCreateTokens = 0;

  while (steps < MAX_STEPS && spent < BUDGET_USD) {
    const res = await getClient().messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: [
        {
          type: "text",
          text: LOCALGPT_SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      tools: toolDefs,
      messages,
    });
    spent += costUsd(res.usage);
    // Phase 3 Task 5: surface prompt-cache hit telemetry so we can confirm
    // Anthropic is honouring cache_control on the system block. After the
    // first call in a 5-min window these counts should be >0.
    totalCacheReadTokens += res.usage.cache_read_input_tokens ?? 0;
    totalCacheCreateTokens += res.usage.cache_creation_input_tokens ?? 0;

    if (res.stop_reason === "end_turn") {
      answer = res.content
        .filter((c): c is Anthropic.TextBlock => c.type === "text")
        .map((c) => c.text)
        .join("\n");
      break;
    }

    if (res.stop_reason === "tool_use") {
      // Sonnet may emit multiple tool_use blocks in a single assistant turn
      // (parallel tool calls). Anthropic's API requires every tool_use id to
      // have a matching tool_result in the next user turn -- a single-tool
      // implementation will 400 when parallel calls happen. Iterate ALL.
      const toolUses = res.content.filter(
        (c): c is Anthropic.ToolUseBlock => c.type === "tool_use",
      );
      if (toolUses.length === 0) break;

      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const toolUse of toolUses) {
        const tool = TOOL_BY_NAME[toolUse.name];
        const t0 = Date.now();
        let output: string;
        let success = true;
        if (!tool) {
          output = `error: unknown tool ${toolUse.name}`;
          success = false;
        } else {
          try {
            output = await tool.run(toolUse.input, ctx);
            if (tool.citedSources) {
              for (const s of tool.citedSources(output)) citedSources.add(s);
            }
            if (tool.retrievedChunks) {
              for (const ch of tool.retrievedChunks(output, ctx)) {
                retrievedChunks.push(ch);
              }
            }
          } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : "unknown";
            output = `error: ${msg}`;
            success = false;
          }
        }
        toolCalls.push({
          name: toolUse.name,
          input: toolUse.input,
          output,
          duration_ms: Date.now() - t0,
          success,
        });
        toolResults.push({
          type: "tool_result",
          tool_use_id: toolUse.id,
          content: output,
        });
      }

      messages.push({ role: "assistant", content: res.content });
      messages.push({ role: "user", content: toolResults });
      // One step per assistant turn, regardless of parallel-tool count
      steps++;
      continue;
    }
    // stop_reason "max_tokens" or anything else unexpected: salvage whatever
    // partial text the model did emit rather than discarding the turn.
    const partial = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    if (partial) answer = partial;
    break;
  }

  if (!answer) {
    if (steps >= MAX_STEPS) stopReason = "step_cap";
    else if (spent >= BUDGET_USD) stopReason = "budget_cap";
  }

  if (!answer && (stopReason === "step_cap" || stopReason === "budget_cap")) {
    // Phase 7 Task 2: STATIC fallback. The previous implementation called
    // Sonnet AGAIN here to summarise -- which (a) blew past the BUDGET_USD /
    // MAX_STEPS cap we had just enforced (adding another ~$0.005 to spent
    // *after* we said we'd stop) and (b) made the cap-fired path indistin-
    // guishable from a successful answer in the telemetry. Now we hard-
    // fail with an honest message + the tool names we DID call so users
    // know what was attempted before the budget tripped. No further LLM
    // calls -- the cap means stop, full stop.
    const toolNamesUsed = [...new Set(toolCalls.map((t) => t.name))];
    answer =
      `Sorry, I couldn't finish answering that question within my budget. ` +
      (toolNamesUsed.length > 0
        ? `I checked: ${toolNamesUsed.join(", ")}. `
        : "") +
      `Try rephrasing or asking something more specific.`;
  }

  // Last-resort guard: the response path must never hand back an empty answer
  // (e.g. an unexpected stop_reason whose salvage came back blank). The cap
  // branch above already fills its own message; this catches everything else.
  if (!answer.trim()) {
    answer = FALLBACK_MESSAGE;
  }

  return {
    answer,
    toolCalls,
    citedSources: [...citedSources],
    costUsd: spent,
    steps,
    stopReason,
    cacheReadInputTokens: totalCacheReadTokens,
    cacheCreationInputTokens: totalCacheCreateTokens,
    retrievedChunks,
  };
}
