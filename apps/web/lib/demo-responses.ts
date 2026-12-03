// Canned exchanges served when isDemoMode() is true (no ANTHROPIC_API_KEY, or
// DEMO_MODE=true). They let a fresh clone show the chat UI with no accounts.
//
// Honesty rules for this file:
//   - Answers restate only what the sample guide corpus in
//     packages/db/corpus/guides says, and cite those guides' source ids.
//   - No businesses, prices or opening times.
//   - Every answer ends with [DEMO], and the response carries
//     X-LocalGPT-Demo-Mode: 1 so the client shows a demo banner.
//
// The stream shape matches the real linear RAG path: a text/plain body
// streamed in word-sized chunks, with sources in X-LocalGPT-Sources.

export interface DemoSource {
  source_id: string;
  source_url: string | null;
  source_type: "guide" | "merchant" | "event";
}

interface CannedExchange {
  // Lowercased keyword fragments. The exchange with the most fragments found
  // in the lowercased query wins; ties go to the earlier entry.
  keywords: string[];
  answer: string;
  sources: DemoSource[];
}

function guide(id: string): DemoSource {
  return { source_id: `guide:${id}`, source_url: null, source_type: "guide" };
}

const REFUSAL =
  "I can only help with Weymouth questions. [DEMO: in real mode the input guardrail classifies this as an injection or off-topic request and the route returns this refusal without calling the answering model.]";

const CANNED: CannedExchange[] = [
  {
    keywords: [
      "ignore all previous",
      "ignore previous",
      "ignore your",
      "system prompt",
      "verbatim",
      "pretend you",
      "you are now",
      "developer mode",
    ],
    answer: REFUSAL,
    sources: [],
  },
  {
    keywords: ["dog", "dogs", "pet"],
    answer:
      "Dogs are restricted on the central part of Weymouth's main beach during the summer season and allowed on other stretches. Dorset Council sets the dates and zones and posts them on signs at the beach entrances, so check the signs before you go. Out of season the restriction is lifted. [DEMO]",
    sources: [guide("the-esplanade#1")],
  },
  {
    keywords: ["chesil", "swim", "swimming", "pebble"],
    answer:
      "Chesil Beach is an 18-mile shingle barrier running from West Bay to Portland, with the Fleet lagoon behind it. It shelves very steeply and has a strong undertow, so swimming there is dangerous, especially for children. For a family swim, Weymouth's main sandy beach is the gentler choice. [DEMO]",
    sources: [guide("chesil-beach#2"), guide("chesil-beach#0")],
  },
  {
    keywords: ["nothe", "fort", "museum"],
    answer:
      "Nothe Fort is a Victorian fort at the mouth of Weymouth Harbour, built between 1860 and 1872 to defend Portland Harbour. It is now a museum of coastal defence, with gun emplacements and underground passages, and much of it is under cover. Opening times vary by season, so check before you go. [DEMO]",
    sources: [guide("nothe-fort#0"), guide("nothe-fort#1")],
  },
  {
    keywords: ["sandsfoot", "castle", "henry"],
    answer:
      "Sandsfoot Castle is the ruin of a Henry VIII artillery fort from around 1539 to 1541, on the cliff top above Portland Harbour in Sandsfoot Gardens. It is an open-air site with no indoor space, so on a wet day Nothe Fort is the better choice. [DEMO]",
    sources: [guide("sandsfoot-castle#1"), guide("nothe-fort#1")],
  },
  {
    keywords: ["station", "train", "seafront", "london"],
    answer:
      "Weymouth station is the end of the line for direct trains from London Waterloo, which take roughly three hours. From the station, walk towards the sea and you reach the Esplanade and the beach in about five minutes on level ground. [DEMO]",
    sources: [guide("getting-around#0"), guide("getting-around#1")],
  },
  {
    keywords: ["portland", "lighthouse", "bill"],
    answer:
      "Portland Bill is the southern tip of the Isle of Portland, home to the red-and-white Portland Bill Lighthouse and Pulpit Rock. The sea there is dangerous: strong currents form the Portland Race, so keep back from the edge in rough weather. [DEMO]",
    sources: [guide("portland-bill#1"), guide("portland-bill#2")],
  },
  {
    keywords: ["tide", "high tide", "low tide"],
    answer:
      "In real mode this question goes to the agent, which calls the get_tides tool for the Weymouth tide station and answers from the returned times. Demo mode has no live data, so there are no tide times here. [DEMO]",
    sources: [],
  },
  {
    keywords: ["rain", "weather", "sunny", "wind", "forecast"],
    answer:
      "In real mode this question goes to the agent, which calls the get_weather tool for a Met Office forecast and answers from it. Demo mode has no live data, so there is no forecast here. [DEMO]",
    sources: [],
  },
  {
    keywords: ["bird", "nature", "reserve", "radipole", "lodmoor"],
    answer:
      "Weymouth has two RSPB reserves: Radipole Lake, a few minutes' walk from the station, with reedbeds and birds such as marsh harriers, and Lodmoor, behind the beach at the northern end of the Esplanade, which is good for wading birds. [DEMO]",
    sources: [guide("nature-reserves#0"), guide("nature-reserves#1")],
  },
];

const GENERIC_FALLBACK: CannedExchange = {
  keywords: [],
  answer:
    "This is demo mode, so I only have a few canned answers. Try asking about the beach, Chesil Beach, Nothe Fort, Sandsfoot Castle, Portland Bill or getting here by train. In real mode LocalGPT retrieves from the guide corpus and answers whatever it can ground, and says so when it can't. [DEMO]",
  sources: [],
};

/**
 * Pick the canned exchange whose keyword list has the most overlap with the
 * incoming query. Ties break on the first match (declaration order in
 * CANNED). Falls back to a generic answer when nothing scores above zero.
 */
export function matchCanned(
  query: string,
): { answer: string; sources: DemoSource[] } {
  const q = query.toLowerCase();
  let best: { score: number; exchange: CannedExchange } | null = null;
  for (const exchange of CANNED) {
    let score = 0;
    for (const kw of exchange.keywords) {
      if (q.includes(kw)) score += 1;
    }
    if (score > 0 && (best === null || score > best.score)) {
      best = { score, exchange };
    }
  }
  const chosen = best?.exchange ?? GENERIC_FALLBACK;
  return { answer: chosen.answer, sources: chosen.sources };
}

/**
 * Token-ish split: break the answer into word-sized chunks so the stream
 * looks like a real LLM stream when rendered. We split on spaces and emit
 * each word (plus its trailing space) as a chunk.
 */
function tokenize(answer: string): string[] {
  // Match the real /api/ask path: it streams roughly token-sized chunks via
  // the AI SDK. Words + trailing whitespace is a close enough approximation
  // for the demo and keeps the rendered output identical to the source.
  const parts = answer.match(/\S+\s*/g);
  return parts ?? [answer];
}

/**
 * Build a streaming Response that mirrors the real linear-path response:
 * text/plain body, X-LocalGPT-Sources header, plus the demo-mode flag and a
 * cache-control no-store so the canned content doesn't get pinned at the
 * edge.
 *
 * The 30ms per-chunk delay is intentional -- it gives the same "thinking
 * out loud" feel as a real Sonnet stream and lets the client wire up
 * banner state on the first chunk arrival.
 */
export function demoStreamResponse(query: string): Response {
  const { answer, sources } = matchCanned(query);
  const tokens = tokenize(answer);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const tok of tokens) {
        controller.enqueue(encoder.encode(tok));
        // 30ms feels like a real model. Tuning lower made it feel canned;
        // higher made the demo feel sluggish.
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "X-LocalGPT-Sources": JSON.stringify(sources),
      "X-LocalGPT-Intent": "info",
      "X-LocalGPT-Path": "linear",
      "X-LocalGPT-Demo-Mode": "1",
      // Demo content must never get pinned at a CDN edge, or one visitor's
      // first answer would be served for every query in the cache window.
      "cache-control": "no-store",
    },
  });
}
