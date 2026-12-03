// Guide corpus loading and chunking for the RAG indexer. Kept free of the
// Supabase and Voyage clients so it can be unit-tested without credentials
// (and without importing voyageai, whose ESM build is broken).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Chunk {
  source_type: "guide" | "merchant" | "event";
  source_id: string;
  source_url: string | null;
  content: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  metadata: Record<string, any>;
}

export interface Guide {
  slug: string;
  title: string;
  tags: string[];
  body: string;
}

// Minimal front-matter reader for the guide files: a leading "---" block of
// `key: value` lines, where `tags` is a comma-separated list.
export function parseGuide(fileName: string, raw: string): Guide {
  const fallbackSlug = fileName.replace(/\.md$/, "");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta: Record<string, string> = {};
  if (m?.[1]) {
    for (const line of m[1].split("\n")) {
      const idx = line.indexOf(":");
      if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return {
    slug: meta.slug || fallbackSlug,
    title: meta.title || fallbackSlug,
    tags: (meta.tags ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    body: (m?.[2] ?? raw).trim(),
  };
}

export function loadGuides(dir: string): Guide[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseGuide(f, readFileSync(join(dir, f), "utf8")));
}

// Split on H2 OR H3 so deeper headings don't bleed across chunks. Each section
// keeps the guide title so a chunk read on its own still names the place.
export function chunkGuide(g: Guide): Chunk[] {
  const sections = ("\n" + g.body)
    .split(/\n#{2,3}\s+/)
    .map((s) => s.replace(/^#\s+.*\n/, "").trim())
    .filter((s) => s.length > 0);
  return sections.map((sec, i) => ({
    source_type: "guide" as const,
    source_id: `guide:${g.slug}#${i}`,
    // No public guide pages ship with this repo, so there is no URL to link.
    source_url: null,
    content: `${g.title}\n${sec}`.slice(0, 3200), // ~800 tokens, under Voyage's per-input cap
    metadata: {
      title: g.title,
      section_index: i,
      tags: g.tags,
    },
  }));
}

