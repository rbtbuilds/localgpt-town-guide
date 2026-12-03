// Shared citation extractor for tools whose output is a JSON array of row
// objects carrying a `source_id`. query_events and query_merchants emit that
// exact shape and cited identically, so this is the single source of truth for
// the extraction (previously copy-pasted byte-for-byte into both tools).
//
// Intentionally NOT shared by the other tools, whose output shapes differ:
//   - find_nearby_merchants wraps rows in a { results: [...] } envelope.
//   - search_corpus emits inline "(source: X)" markers, parsed by regex.

export function extractSourceIdsFromJsonArray(out: string): string[] {
  try {
    const parsed = JSON.parse(out) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((r) =>
        typeof r === "object" && r !== null && "source_id" in r
          ? String((r as { source_id: unknown }).source_id)
          : null,
      )
      .filter((s): s is string => Boolean(s));
  } catch {
    return [];
  }
}
