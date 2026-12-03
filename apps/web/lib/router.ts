// LocalGPT intent router -- cheap Haiku classifier that splits incoming
// queries into the linear-RAG vs agent-loop paths.
//
// Output is a single token. We coerce to a known Intent and default to 'info'
// on any parse miss -- the linear path is the safe fallback.
//
// Spec source: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4.

import Anthropic from "@anthropic-ai/sdk";

export type Intent = "info" | "action" | "ambiguous";

// Lazy so the module is importable in unit tests without an API key.
let _client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_client) _client = new Anthropic();
  return _client;
}

export const SYSTEM = `
Classify the user's question into ONE of:
- "info" -- answerable from the directory and guides, INCLUDING recommendations and "best X", "who does the best", "where can I get", or "recommend a ..." questions about food, drink, shops and places. Examples: "is The Esplanade pet-friendly?", "where can I get fish and chips?", "best chinese takeaway in Weymouth", "best chow mein in Weymouth", "recommend somewhere for a curry"
- "action" -- needs LIVE data OR a tool. This includes: current opening hours / open-now, weather, tide, today's events, booking; AND any proximity / "near me" / "nearest" / "closest" request; AND any local-services / tradesperson request (plumber, electrician, locksmith, mechanic, MOT garage, taxi, pharmacy) that needs the find_nearby_merchants tool and a postcode. Examples: "is the harbour cafe open now?", "what's on this Saturday?", "book a table for 7pm", "emergency plumber near me", "nearest locksmith", "MOT garage in Portland"
- "ambiguous" -- under-specified, needs a clarifying question. Example: "where should I go tonight?". NOTE: a "near me" services request is NOT ambiguous; it is "action" (the agent will ask for the postcode itself).

IMPORTANT: a "best X" or "recommend X" question is INFO, even when X is a takeaway, restaurant, or service. Only choose "action" when the user wants live data (open now), a booking, or a proximity result ("near me" or a postcode).

Reply with ONLY the single word: info, action, or ambiguous.
`.trim();

export async function classifyIntent(query: string): Promise<Intent> {
  const res = await getClient().messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 8,
    system: SYSTEM,
    messages: [{ role: "user", content: query }],
  });
  const block = res.content.find((c) => c.type === "text");
  const text = block && block.type === "text"
    ? block.text.trim().toLowerCase()
    : "info";
  if (text.startsWith("action")) return "action";
  if (text.startsWith("ambig")) return "ambiguous";
  return "info";
}
