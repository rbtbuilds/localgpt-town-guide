// The LocalGPT model sometimes appends a trailing "Sources: merchant:slug, ..."
// line that duplicates the source chips rendered below the answer bubble. We
// strip it at RENDER time only -- stored state, the API payload, and the
// semantic cache keep the full text.
//
// IMPORTANT: this is anchored to the LAST non-empty line only. An earlier
// version used an unanchored single-line regex (/\n?\s*Sources?:\s*.*$/im)
// which, on multi-line LLM prose, matched the FIRST "Source:"/"Sources:"
// occurrence anywhere and ate the rest of that line -- deleting legitimate
// mid-answer content (e.g. "The main source: a guidebook, says X."). We
// operate on the final line so only a genuine trailing Sources line is removed.
export function stripTrailingSources(text: string): string {
  const lines = text.split("\n");
  let last = lines.length - 1;
  while (last >= 0 && (lines[last] ?? "").trim() === "") last--;
  if (last >= 0 && /^\s*Sources?:/i.test(lines[last] ?? "")) {
    return lines.slice(0, last).join("\n").replace(/\s+$/, "");
  }
  return text;
}
