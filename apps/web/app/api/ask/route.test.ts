import { describe, it, expect, vi } from "vitest";

// route.ts imports a heavy dependency graph (AI SDK, Anthropic, Supabase,
// Voyage via rag, telemetry). None of it is exercised by the pure-function
// unit tests below, so stub the modules that touch network / native SDKs at
// import time. parseHistory + the POST validation are the units under test.
const afterTasks = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", () => ({
  after: (fn: () => unknown) => {
    afterTasks.push(Promise.resolve().then(fn));
  },
}));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => ({}) }));
vi.mock("ai", () => ({ streamText: vi.fn() }));
vi.mock("@/lib/rag", () => ({
  retrieve: vi.fn(),
  formatChunksForPrompt: vi.fn(),
}));
vi.mock("@/lib/router", () => ({ classifyIntent: vi.fn() }));
vi.mock("@/lib/agent", () => ({ runAgent: vi.fn() }));
vi.mock("@/lib/guardrails/input", () => ({ inputGuardrail: vi.fn() }));
vi.mock("@/lib/guardrails/output", () => ({ outputGuardrail: vi.fn() }));
vi.mock("@/lib/semantic-cache", () => ({
  semanticLookup: vi.fn(),
  semanticStore: vi.fn(),
  ttlForIntent: vi.fn(),
}));
vi.mock("@/lib/telemetry", () => ({
  applyUsageToTelemetry: vi.fn(),
  captureAsk: vi.fn(),
  flush: vi.fn(),
  withSpan: (_name: string, fn: () => unknown) => fn(),
}));
vi.mock("@/lib/budget", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ ok: true }),
  dailyKillSwitchActive: vi.fn().mockResolvedValue(false),
  recordCost: vi.fn(),
}));
vi.mock("@/lib/sponsored", () => ({ surfaceSponsoredCards: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ supabaseService: vi.fn() }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/lib/demo-responses", () => ({ demoStreamResponse: vi.fn() }));

import { inputGuardrail } from "@/lib/guardrails/input";
import { outputGuardrail } from "@/lib/guardrails/output";
import { semanticLookup, semanticStore } from "@/lib/semantic-cache";
import { runAgent } from "@/lib/agent";
import { classifyIntent } from "@/lib/router";
import { retrieve, formatChunksForPrompt } from "@/lib/rag";
import { surfaceSponsoredCards } from "@/lib/sponsored";
import { applyUsageToTelemetry } from "@/lib/telemetry";
import { streamText } from "ai";
import { POST } from "./route";
import { parseHistory } from "@/lib/ask/history";

describe("parseHistory hardening", () => {
  it("rejects turns longer than 2000 chars", () => {
    const h = [{ role: "user", content: "x".repeat(5000) }];
    expect(parseHistory(h)).toEqual([]);
  });
  it("rejects non-alternating or assistant-first history", () => {
    expect(parseHistory([{ role: "assistant", content: "hi" }])).toEqual([]);
    expect(
      parseHistory([
        { role: "user", content: "a" },
        { role: "user", content: "b" },
      ]),
    ).toEqual([]);
  });
  it("rejects history whose last turn is not assistant", () => {
    expect(parseHistory([{ role: "user", content: "a" }])).toEqual([]);
  });
  it("rejects when total content exceeds 8000 chars", () => {
    const big = "y".repeat(1500);
    const turns = [
      { role: "user", content: big },
      { role: "assistant", content: big },
      { role: "user", content: big },
      { role: "assistant", content: big },
      { role: "user", content: big },
      { role: "assistant", content: big },
    ];
    expect(parseHistory(turns)).toEqual([]);
  });
  it("accepts a valid alternating user-first / assistant-last history", () => {
    const turns = [
      { role: "user", content: "emergency plumber near me" },
      { role: "assistant", content: "What is your postcode?" },
    ];
    expect(parseHistory(turns)).toEqual(turns);
  });
});

describe("POST query validation", () => {
  it("returns 400 when query is not a string", async () => {
    const req = new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: 42 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
  it("returns 400 when query is an empty/whitespace string", async () => {
    const req = new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "   " }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
  it("returns 400 when query exceeds 1000 chars", async () => {
    const req = new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "x".repeat(1001) }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});

describe("POST agent failure handling (A7)", () => {
  it("returns a friendly 200 body when runAgent throws (529 etc)", async () => {
    vi.mocked(inputGuardrail).mockResolvedValue({ safe: true, verdict: "safe" });
    vi.mocked(semanticLookup).mockResolvedValue(null);
    vi.mocked(runAgent).mockRejectedValue(new Error("529 overloaded"));
    // A valid alternating history forces intent=action (the agent path).
    const req = new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: "DT4 8TA",
        messages: [
          { role: "user", content: "emergency plumber near me" },
          { role: "assistant", content: "What is your postcode?" },
        ],
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rejected?: boolean; answer?: string };
    expect(body.rejected).toBe(true);
    expect(typeof body.answer).toBe("string");
    expect((body.answer ?? "").length).toBeGreaterThan(0);
  });
});

describe("POST linear path semantic cache", () => {
  type FinishArgs = {
    text: string;
    totalUsage: { inputTokens: number; outputTokens: number };
  };

  async function answerInfoQuestion(): Promise<void> {
    afterTasks.length = 0;
    vi.mocked(semanticStore).mockClear();
    vi.mocked(inputGuardrail).mockResolvedValue({ safe: true, verdict: "safe" });
    vi.mocked(semanticLookup).mockResolvedValue(null);
    vi.mocked(classifyIntent).mockResolvedValue("info");
    vi.mocked(retrieve).mockResolvedValue([
      {
        chunk_id: "c1",
        source_type: "guide",
        source_id: "guide:chesil-beach#0",
        source_url: null,
        content: "Chesil Beach is a long shingle ridge.",
        metadata: {},
        similarity: 0.8,
      },
    ]);
    vi.mocked(formatChunksForPrompt).mockReturnValue("context");
    vi.mocked(surfaceSponsoredCards).mockResolvedValue([]);
    vi.mocked(applyUsageToTelemetry).mockReturnValue(
      {} as ReturnType<typeof applyUsageToTelemetry>,
    );
    let onFinish: ((args: FinishArgs) => Promise<void>) | undefined;
    vi.mocked(streamText).mockImplementation(((opts: {
      onFinish: (args: FinishArgs) => Promise<void>;
    }) => {
      onFinish = opts.onFinish;
      return { toTextStreamResponse: () => new Response("streamed") };
    }) as unknown as typeof streamText);

    const res = await POST(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "Is Chesil Beach good for swimming?" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(onFinish).toBeDefined();
    await onFinish?.({
      text: "Swimming is dangerous there. Sources: guide:chesil-beach#0",
      totalUsage: { inputTokens: 10, outputTokens: 5 },
    });
    await Promise.all(afterTasks);
  }

  it("caches an answer that passes the output guardrail", async () => {
    vi.mocked(outputGuardrail).mockResolvedValue({
      safe: true,
      citation_ok: true,
      topic_ok: true,
      reason: "ok",
    });
    await answerInfoQuestion();
    expect(semanticStore).toHaveBeenCalledTimes(1);
  });

  it("does not cache an answer that fails the output guardrail", async () => {
    vi.mocked(outputGuardrail).mockResolvedValue({
      safe: false,
      citation_ok: false,
      topic_ok: true,
      reason: "ungrounded",
    });
    await answerInfoQuestion();
    expect(semanticStore).not.toHaveBeenCalled();
  });

  it("does not cache when the output guardrail errors", async () => {
    vi.mocked(outputGuardrail).mockRejectedValue(new Error("529 overloaded"));
    await answerInfoQuestion();
    expect(semanticStore).not.toHaveBeenCalled();
  });
});
