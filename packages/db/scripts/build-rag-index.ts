// LocalGPT ingestion job.
//
// Reads three corpora and writes them into Supabase rag_chunks + rag_embeddings:
//   1. Guide pages      -- Markdown files in packages/db/corpus/guides, split on
//                          H2/H3 boundaries
//   2. Postgres merchants -- one structured-prose chunk per active merchant
//   3. Postgres events    -- one chunk per event
//
// Embeddings are batched to Voyage-3 (document mode). Upserts are keyed by
// source_id; orphans are GC'd at the end via the gc_orphaned_chunks RPC.
//
// Run with:
//   pnpm --filter @localgpt/db rag:rebuild
//
// Required env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL),
//               SUPABASE_SERVICE_ROLE_KEY, VOYAGE_API_KEY
//
// The merchants PostgREST join still flows as `any`: the join syntax
// `merchants.select("*, listings(...)")` produces a row type the typed
// supabase-js client cannot infer narrowly enough to be useful here.

import { resolve } from "node:path";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { VoyageAIClient } from "voyageai";
import type { Database } from "../types/database";
import { chunkGuide, loadGuides, type Chunk } from "./guides";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const VOYAGE_API_KEY = process.env.VOYAGE_API_KEY ?? "";
const GUIDES_DIR = resolve(process.cwd(), "corpus/guides");

// Fail fast on missing keys rather than blowing up partway through a long run.
function assertEnv(): void {
  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!VOYAGE_API_KEY) missing.push("VOYAGE_API_KEY");
  if (missing.length > 0) {
    throw new Error(`[rag-index] missing env: ${missing.join(", ")}`);
  }
}

// Created on first use, after assertEnv().
let _supabase: ReturnType<typeof createSupabaseClient<Database>> | null = null;
function db() {
  _supabase ??= createSupabaseClient<Database>(
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
  );
  return _supabase;
}
let _voyage: VoyageAIClient | null = null;
function voyage(): VoyageAIClient {
  _voyage ??= new VoyageAIClient({ apiKey: VOYAGE_API_KEY });
  return _voyage;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function chunkMerchant(m: any): Chunk[] {
  // Listings is a 1:1 relation off merchants; PostgREST returns it as an
  // object when the FK is unique, as an array otherwise. Handle both.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const l: any = Array.isArray(m?.listings) ? m.listings[0] : m?.listings;
  const tags: string[] = Array.isArray(l?.tags) ? l.tags : [];
  // hours_jsonb has TWO shapes in the wild: the seed shape
  // { mon: [["11:00","21:00"]], ... } (array of [open,close] ranges) and the
  // harvest shape { monday: "09:00-17:00", ... } (a plain string per day).
  // Collapse either (plus a defensive flat string[]) to a short human-readable
  // summary -- a single day's value must never be assumed to be array-shaped.
  const hoursObj = (l?.hours_jsonb ?? {}) as Record<string, unknown>;
  const summariseDay = (value: unknown): string => {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) {
      return value
        .map((r) => (Array.isArray(r) ? r.join("-") : String(r)))
        .join(", ");
    }
    return "";
  };
  const hoursSummary =
    Object.keys(hoursObj).length === 0
      ? "see listing"
      : Object.entries(hoursObj)
          .map(([day, value]) => `${day} ${summariseDay(value)}`.trim())
          .filter((s) => s.length > 0)
          .join("; ") || "see listing";
  const addr =
    (l?.address_jsonb?.line1 as string | undefined) ?? "see listing";
  const slug = m?.slug ?? m?.id;
  const content = [
    `MERCHANT: ${m?.name ?? "unknown"}`,
    `CATEGORY: ${m?.category ?? "unknown"}`,
    `ADDRESS: ${addr}, Weymouth`,
    `OPENING: ${hoursSummary}`,
    `TAGS: ${tags.join(", ") || "none"}`,
    `TAGLINE: ${l?.tagline ?? ""}`,
    `DESCRIPTION: ${l?.description ?? ""}`,
  ].join("\n");
  const base: Chunk = {
    source_type: "merchant",
    source_id: `merchant:${slug}`,
    source_url: `/business/${slug}`,
    content,
    metadata: {
      merchant_id: m?.id,
      tags,
      category: m?.category,
      sponsor_tier: m?.sponsor_tier ?? null,
    },
  };
  return [base];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function chunkEvent(e: any): Chunk {
  const slug = e?.slug ?? e?.id;
  return {
    source_type: "event",
    source_id: `event:${slug}`,
    source_url: `/events/${slug}`,
    content: [
      `${e?.title ?? "Event"} -- ${e?.summary ?? ""}`,
      `Location: ${e?.venue ?? "TBA"}`,
      `What to expect: ${e?.description ?? ""}`,
    ].join("\n"),
    metadata: {
      event_date: e?.event_date,
      venue: e?.venue,
      tags: e?.tags ?? [],
    },
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Embed one batch with bounded retry on Voyage 429 (rate limit). The free tier
// is 3 RPM / 10K TPM, so a large corpus rebuild can trip the limiter; we back
// off and retry rather than aborting a long run on a transient 429. The status
// code lives at err.statusCode on the voyageai client error.
async function embedBatch(texts: string[]): Promise<number[][]> {
  const MAX_RETRIES = 6;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await voyage().embed({
        input: texts,
        model: "voyage-3",
        inputType: "document",
      });
      return (res.data ?? []).map((d) => d.embedding ?? []);
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 429 && attempt < MAX_RETRIES) {
        const waitMs = Math.min(60_000, 5_000 * 2 ** attempt);
        console.warn(
          `[rag-index] Voyage 429 (rate limit) -- backing off ${Math.round(waitMs / 1000)}s (attempt ${attempt + 1}/${MAX_RETRIES})`,
        );
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
}

// supabase gen:types models the pgvector column as `string | null` (vector(N)
// limitation). The canonical literal form is `[v1,v2,...]`.
function toPgVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}

function chunkArray<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function upsertChunks(
  chunks: Chunk[],
  embeddings: number[][],
): Promise<void> {
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const emb = embeddings[i];
    if (!c || !emb) continue;
    const { data, error } = await db()
      .from("rag_chunks")
      .upsert(
        {
          source_type: c.source_type,
          source_id: c.source_id,
          source_url: c.source_url,
          content: c.content,
          metadata: c.metadata,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "source_id" },
      )
      .select("id")
      .single();
    if (error || !data) {
      throw new Error(`upsert chunk failed: ${error?.message ?? "no row"}`);
    }
    const { error: e2 } = await db()
      .from("rag_embeddings")
      .upsert(
        { chunk_id: data.id, embedding: toPgVectorLiteral(emb) },
        { onConflict: "chunk_id" },
      );
    if (e2) {
      throw new Error(`upsert embedding failed: ${e2.message}`);
    }
  }
}

async function main(): Promise<void> {
  assertEnv();
  console.log("[rag-index] fetching sources...");
  const guides = loadGuides(GUIDES_DIR);
  // listings carry the descriptive content (description, tagline, tags,
  // address_jsonb, hours_jsonb). Join via the 1:1 FK so chunkMerchant has
  // everything it needs in one row.
  const merchantsRes = await db()
    .from("merchants")
    .select("*, listings(description, tagline, tags, address_jsonb, hours_jsonb)")
    .eq("status", "active");
  // Fail fast on a fetch error: an unchecked error here meant `data ?? []`
  // silently produced 0 merchant chunks, and the GC pass below would then
  // wipe the entire merchant corpus (orphaned because no source_id was
  // produced this run). supabase-js v2 returns { data, error } and never
  // throws, so the error MUST be inspected explicitly.
  if (merchantsRes.error) {
    throw new Error(`merchants fetch failed: ${merchantsRes.error.message}`);
  }
  // An empty merchant table is legitimate (the public sample corpus has no
  // businesses); a fetch error is not, and is handled above.
  const merchants = merchantsRes.data ?? [];
  // Events table now exists (migration 0015) and the typed client models it,
  // so the previous @ts-expect-error guard was removed. Unlike merchants, an
  // empty events table is legitimate -- but a fetch ERROR is not, and must not
  // be swallowed (it would GC every event:* chunk). On error, leave
  // eventsFetched=false so we skip GC of event chunks entirely (see below).
  let events: unknown[] = [];
  let eventsFetched = false;
  try {
    const eventsRes = await db().from("events").select("*");
    if (eventsRes.error) {
      throw new Error(`events fetch failed: ${eventsRes.error.message}`);
    }
    events = eventsRes.data ?? [];
    eventsFetched = true;
  } catch (err) {
    // table not present / unreachable / errored fetch -- skip events entirely
    // and DO NOT include event chunks in the GC scope (see valid_ids below).
    console.error(
      "[rag-index] events fetch failed; skipping event chunks (will not GC them):",
      err instanceof Error ? err.message : String(err),
    );
    eventsFetched = false;
  }

  const chunks: Chunk[] = [
    ...guides.flatMap(chunkGuide),
    ...(merchants as unknown[]).flatMap((m) => chunkMerchant(m)),
    ...(events as unknown[]).map(chunkEvent),
  ];
  // Refuse to run the GC pass over an empty set: it would wipe the corpus.
  if (chunks.length === 0) {
    throw new Error("no chunks produced; refusing to index (would GC the corpus)");
  }
  // Batch size + inter-batch delay are env-tunable so a constrained Voyage tier
  // (free: 3 RPM / 10K TPM) can rebuild without tripping the limiter. Defaults
  // (128 / 0ms) preserve the original prod behaviour exactly; the local proof
  // run sets RAG_EMBED_BATCH=24 + RAG_EMBED_DELAY_MS=21000 to stay under 3 RPM.
  const batchSize = Math.max(1, Number(process.env.RAG_EMBED_BATCH ?? 128));
  const delayMs = Math.max(0, Number(process.env.RAG_EMBED_DELAY_MS ?? 0));
  console.log(
    `[rag-index] ${chunks.length} chunks total (guides=${guides.length}, merchants=${(merchants as unknown[]).length}, events=${(events as unknown[]).length}) -- embedding in batches of ${batchSize}...`,
  );

  const batches = chunkArray(chunks, batchSize);
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const embeddings = await embedBatch(batch.map((c) => c.content));
    await upsertChunks(batch, embeddings);
    console.log(`[rag-index] upserted ${batch.length} (batch ${i + 1}/${batches.length})`);
    if (delayMs > 0 && i < batches.length - 1) await sleep(delayMs);
  }

  // GC orphaned chunks (anything whose source_id is no longer produced).
  // gc_orphaned_chunks deletes EVERY chunk whose source_id is not in valid_ids,
  // with no source_type scope. So if the events fetch failed this run, the
  // event:* ids would be absent from valid_ids and every event chunk would be
  // wiped. Guard that case: when events were NOT successfully fetched, pull the
  // existing event:* source_ids straight from rag_chunks and add them to the
  // valid set so the GC pass leaves event chunks untouched.
  const valid = chunks.map((c) => c.source_id);
  if (!eventsFetched) {
    const existingEvents = await db()
      .from("rag_chunks")
      .select("source_id")
      .eq("source_type", "event");
    if (existingEvents.error) {
      // Cannot enumerate existing event chunks safely -> do NOT GC at all this
      // run rather than risk deleting events we could not account for.
      console.error(
        "[rag-index] could not enumerate existing event chunks; skipping GC to avoid data loss:",
        existingEvents.error.message,
      );
      process.exitCode = 1;
      return;
    }
    for (const row of existingEvents.data ?? []) {
      if (row.source_id) valid.push(row.source_id);
    }
  }
  const gcRes = await db().rpc("gc_orphaned_chunks", { valid_ids: valid });
  if (gcRes.error) {
    console.error("gc_orphaned_chunks failed:", gcRes.error.message);
    process.exitCode = 1;
    return;
  }
  console.log(`[rag-index] gc removed ${gcRes.data ?? 0} orphaned chunks`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
