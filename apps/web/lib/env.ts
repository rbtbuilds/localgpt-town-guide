// Env helpers for graceful fallback when the production keys are absent.
//
// The demo deploy ships without API keys so the full site (merchant pages,
// /ask UI, cookie banner, etc.) renders, but the /ask route falls back to a
// pre-recorded canned response stream instead of calling Anthropic. The
// production path is unchanged when ANTHROPIC_API_KEY is present.
//
// Refs: README.deploy.md, apps/web/app/api/ask/route.ts (demo guard at top
// of POST), apps/web/lib/demo-responses.ts.

/**
 * Returns true when /ask should serve canned demo responses instead of
 * calling Anthropic. Two triggers:
 *
 *   1. DEMO_MODE === "true" -- explicit opt-in (useful for a preview deploy
 *      that does have keys but should still show demo content).
 *   2. ANTHROPIC_API_KEY missing or blank -- zero-config fallback so a
 *      fresh `vercel --prod` clone never 500s on /ask.
 *
 * Anything else (key present, DEMO_MODE not "true") returns false -- the
 * real LLM + RAG path runs unchanged.
 */
export function isDemoMode(): boolean {
  if (process.env.DEMO_MODE === "true") return true;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || key.trim() === "") return true;
  return false;
}
