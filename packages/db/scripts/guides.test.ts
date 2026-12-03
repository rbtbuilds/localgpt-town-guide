import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { chunkGuide, parseGuide } from "./guides";

const GUIDES = resolve(__dirname, "../corpus/guides");

describe("parseGuide", () => {
  it("reads front matter and body", () => {
    const g = parseGuide(
      "x.md",
      "---\nslug: nothe-fort\ntitle: Nothe Fort\ntags: history, museum\n---\n\n## The fort\nText.",
    );
    expect(g.slug).toBe("nothe-fort");
    expect(g.title).toBe("Nothe Fort");
    expect(g.tags).toEqual(["history", "museum"]);
    expect(g.body).toBe("## The fort\nText.");
  });

  it("falls back to the file name when front matter is missing", () => {
    const g = parseGuide("sandsfoot-castle.md", "## Section\nBody");
    expect(g.slug).toBe("sandsfoot-castle");
    expect(g.tags).toEqual([]);
  });
});

describe("chunkGuide", () => {
  it("emits one chunk per H2/H3 section, prefixed with the title", () => {
    const chunks = chunkGuide({
      slug: "harbour",
      title: "Weymouth Harbour",
      tags: [],
      body: "## One\nFirst.\n\n### Two\nSecond.",
    });
    expect(chunks.map((c) => c.source_id)).toEqual([
      "guide:harbour#0",
      "guide:harbour#1",
    ]);
    expect(chunks[0]?.content).toBe("Weymouth Harbour\nOne\nFirst.");
    expect(chunks.every((c) => c.source_url === null)).toBe(true);
  });

  it("chunks every shipped guide into at least one section with unique ids", () => {
    const ids = readdirSync(GUIDES)
      .filter((f) => f.endsWith(".md"))
      .flatMap((f) =>
        chunkGuide(parseGuide(f, readFileSync(join(GUIDES, f), "utf8"))),
      )
      .map((c) => c.source_id);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
