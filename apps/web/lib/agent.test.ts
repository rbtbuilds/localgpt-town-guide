import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAgentMessages, runAgent, type AgentTurn } from "./agent";

// Mock the Anthropic SDK so runAgent's getClient() returns a controllable
// messages.create. We craft the response shape (stop_reason + content blocks)
// to exercise the max_tokens salvage + empty-answer fallback paths.
const createMock = vi.fn();
vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class {
      messages = { create: createMock };
    },
  };
});

afterEach(() => vi.clearAllMocks());

describe("runAgent salvage + fallback", () => {
  it("salvages partial text when the model stops on max_tokens", async () => {
    createMock.mockResolvedValueOnce({
      stop_reason: "max_tokens",
      content: [{ type: "text", text: "The Harbour Cafe is open late" }],
      usage: { input_tokens: 10, output_tokens: 20 },
    });
    const r = await runAgent("fish and chips", "NONCE");
    expect(r.answer).toBe("The Harbour Cafe is open late");
  });

  it("falls back to a non-empty message when the response has no text", async () => {
    createMock.mockResolvedValueOnce({
      stop_reason: "max_tokens",
      content: [],
      usage: { input_tokens: 10, output_tokens: 0 },
    });
    const r = await runAgent("fish and chips", "NONCE");
    expect(r.answer.trim().length).toBeGreaterThan(0);
  });
});

describe("buildAgentMessages (multi-turn seeding)", () => {
  it("seeds prior turns then the new query (with marker nonce)", () => {
    const history: AgentTurn[] = [
      { role: "user", content: "emergency plumber near me" },
      { role: "assistant", content: "What's your postcode?" },
    ];
    const msgs = buildAgentMessages(history, "DT4 8TA", "NONCE123");
    expect(msgs).toHaveLength(3);
    expect(msgs[0]).toEqual({ role: "user", content: "emergency plumber near me" });
    expect(msgs[1]).toEqual({ role: "assistant", content: "What's your postcode?" });
    expect(msgs[2]!.role).toBe("user");
    expect(msgs[2]!.content).toContain("NONCE123");
    expect(msgs[2]!.content).toContain("DT4 8TA");
  });

  it("works with no history (single new query)", () => {
    const msgs = buildAgentMessages([], "best fish and chips in Weymouth", "N");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.role).toBe("user");
    expect(msgs[0]!.content).toContain("best fish and chips in Weymouth");
  });
});
