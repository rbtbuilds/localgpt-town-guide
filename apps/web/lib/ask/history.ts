// History parsing for the /api/ask route. Lives outside the route file because
// Next.js route modules may only export route fields (POST, runtime, ...) and
// the test suite needs to import parseHistory directly.

export interface AskMessage {
  role: "user" | "assistant";
  content: string;
}

// Keep only well-formed {user|assistant, non-empty string} turns, the last
// MAX_HISTORY_TURNS of them, to bound token cost. History is attacker-supplied
// (the client sends prior turns back), so it is hardened: per-turn + aggregate
// content caps, and strict alternation starting at `user` and ending at
// `assistant`. ANY violation degrades the whole history to [] (treated as a
// fresh conversation) -- it must never 500. Returning [] here is what makes the
// route's `history.length > 0` intent shortcut safe (only valid, non-empty
// histories force the agent path).
const MAX_HISTORY_TURNS = 6;
const MAX_TURN_CHARS = 2000;
const MAX_TOTAL_HISTORY_CHARS = 8000;
export function parseHistory(raw: unknown): AskMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: AskMessage[] = [];
  for (const m of raw as unknown[]) {
    if (!m || typeof m !== "object") return [];
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    // Per-turn validity: role in {user, assistant}, content a non-empty string
    // no longer than MAX_TURN_CHARS. A single bad turn voids the whole history.
    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string" ||
      content.trim() === "" ||
      content.length > MAX_TURN_CHARS
    ) {
      return [];
    }
    out.push({ role, content });
  }
  const trimmed = out.slice(-MAX_HISTORY_TURNS);
  if (trimmed.length === 0) return [];
  // Aggregate content cap.
  const totalChars = trimmed.reduce((n, t) => n + t.content.length, 0);
  if (totalChars > MAX_TOTAL_HISTORY_CHARS) return [];
  // Strict alternation: must start with `user`, end with `assistant`, and
  // alternate roles throughout. Anything else is malformed -- treat as none.
  if (trimmed[0]!.role !== "user") return [];
  if (trimmed[trimmed.length - 1]!.role !== "assistant") return [];
  for (let i = 1; i < trimmed.length; i++) {
    if (trimmed[i]!.role === trimmed[i - 1]!.role) return [];
  }
  return trimmed;
}
