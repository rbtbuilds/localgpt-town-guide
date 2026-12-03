// /api/health -- smoke endpoint. Returns 200 with a timestamp so a script
// can wait for the dev server (or a preview deploy) before running evals.

export const runtime = "edge";

export async function GET(): Promise<Response> {
  return Response.json({ ok: true, ts: new Date().toISOString() });
}
