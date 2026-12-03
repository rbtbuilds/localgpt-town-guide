// Sponsored card scorer -- decoupled from the agent loop.
//
// Spec sec.9: the model NEVER knows about sponsorship. After the answer is
// generated, the route invokes surfaceSponsoredCards() with the user's
// query. We embed the query, call the match_sponsored_merchants RPC
// (Phase 4 migration 0007), and return the top N cards ranked by tier then
// similarity. Cards render alongside the answer with a "Sponsored" badge.
//
// Relevance threshold (min_similarity = 0.55) is a hard floor: we will never
// surface a sponsor that has nothing to do with the question.
//
// Refs: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.9.

import { supabaseService } from "./supabase/server";
import { embed } from "./voyage";

// pgvector wire-format helper. supabase gen:types models vector(N) args as
// `string`; the canonical literal form is `[v1,v2,...]`. Keep this in sync
// with the same helper in lib/rag.ts.
function toPgVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}

export type SponsorTier = "bronze" | "silver" | "gold" | "platinum";

export interface SponsoredCard {
  merchant_id: string;
  slug: string;
  name: string;
  category: string | null;
  tags: string[];
  tier: SponsorTier;
  similarity: number;
  href: string;
}

interface SponsoredRow {
  merchant_id: string;
  slug: string | null;
  name: string;
  category: string | null;
  tags: string[] | null;
  sponsor_tier: SponsorTier;
  similarity: number;
}

export async function surfaceSponsoredCards(
  query: string,
  count = 2,
): Promise<SponsoredCard[]> {
  if (!query || count <= 0) return [];
  let qe: number[] = [];
  try {
    const embeddings = await embed({
      input: query,
      model: "voyage-3",
      inputType: "query",
    });
    qe = embeddings[0] ?? [];
  } catch {
    return [];
  }
  if (qe.length === 0) return [];

  const sb = supabaseService();
  const { data, error } = await sb.rpc("match_sponsored_merchants", {
    query_embedding: toPgVectorLiteral(qe),
    min_similarity: 0.55,
    // Push the cardinality cap into SQL so we don't fetch 6 rows we'll discard.
    limit_count: count,
  });
  if (error || !data) return [];

  // RPC Returns row has category: string, slug: string (both non-null in the
  // generated type); the local SponsoredRow widens slug to string | null to
  // be defensive against future schema changes. Re-shape via unknown.
  const rows = data as unknown as SponsoredRow[];
  return rows.map((r) => ({
    merchant_id: r.merchant_id,
    slug: r.slug ?? r.merchant_id,
    name: r.name,
    category: r.category,
    tags: r.tags ?? [],
    tier: r.sponsor_tier,
    similarity: r.similarity,
    // Real merchant route is /business/<slug> -- see apps/web/app/(town)/business/[slug]/.
    href: `/business/${r.slug ?? r.merchant_id}`,
  }));
}
