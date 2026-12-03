// query_events tool -- live events lookup for "what's on" style questions.
//
// Reads the public.events table (migration 0015), populated by the events
// poller. Returns a compact text summary (title, date, venue) for the LocalGPT
// agent. Keeps the withToolCache wrapper and the same run/citedSources shape
// as the other live-data tools (see query-merchants.ts for the pattern).

import { z } from "zod";
import { supabaseService } from "@/lib/supabase/server";
import { londonDayBounds } from "@/lib/events/normalize";
import { withToolCache } from "../tool-result-cache";
import { extractSourceIdsFromJsonArray } from "./cited-sources";

// Phase 3 cache TTL: 5 min. Events table is read-mostly intra-day.
const TTL_SECONDS = 5 * 60;

export const queryEventsInputSchema = z.object({
  from: z.string().describe("ISO date YYYY-MM-DD (inclusive)"),
  to: z
    .string()
    .optional()
    .describe("ISO date YYYY-MM-DD (inclusive); defaults to from"),
  limit: z.number().int().min(1).max(20).default(10),
});

export type QueryEventsInput = z.infer<typeof queryEventsInputSchema>;

interface EventRow {
  title: string;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
  venue: string | null;
  source_url: string | null;
  slug: string;
}

// Default town. The agent is single-tenant per deploy; events are filtered to
// the active town plus its sibling (portland), matching how the /events page
// shows "across {town} and Portland".
const TOWN_SLUGS = ["weymouth", "portland"];

function dayLabel(iso: string, allDay: boolean): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });
  if (allDay) return date;
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
  return `${date} ${time}`;
}

export const queryEventsTool = {
  name: "query_events" as const,
  description:
    'Query LIVE events data -- what is on, when, where. Use for date-bound questions ("what is on this Saturday", "events next week"). Provide a date or date range. Do NOT use for general town info.',
  inputSchema: queryEventsInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      from: { type: "string", description: "ISO date YYYY-MM-DD (inclusive)" },
      to: {
        type: "string",
        description: "ISO date YYYY-MM-DD (inclusive); defaults to from",
      },
      limit: { type: "integer", minimum: 1, maximum: 20, default: 10 },
    },
    required: ["from"],
  },
  async run({ from, to, limit }: QueryEventsInput): Promise<string> {
    const { value } = await withToolCache(
      "query_events",
      { from, to, limit },
      TTL_SECONDS,
      async () => {
        const sb = supabaseService();
        const max = limit ?? 10;
        // Inclusive [from 00:00, to 23:59:59] window in Europe/London. The agent
        // passes calendar dates; we bracket the full London days so a 23:00 UTC
        // event in summer is not pushed out of "today" by the +01:00 offset.
        const toDay = to ?? from;
        const fromTs = londonDayBounds(from).fromIso;
        const toTs = londonDayBounds(toDay).toIso;

        const { data, error } = await sb
          .from("events")
          .select("title, start_at, end_at, all_day, venue, source_url, slug")
          .in("town_slug", TOWN_SLUGS)
          .gte("start_at", fromTs)
          .lte("start_at", toTs)
          .order("start_at", { ascending: true })
          .limit(max);

        if (error) return `error: ${error.message}`;

        const rows = (data ?? []) as EventRow[];
        if (rows.length === 0) return "No events available right now.";

        // Compact JSON the agent can cite. source_id mirrors the merchants
        // tool so citedSources can extract it uniformly.
        return JSON.stringify(
          rows.map((r) => ({
            source_id: `event:${r.slug}`,
            title: r.title,
            when: dayLabel(r.start_at, r.all_day),
            venue: r.venue,
            url: r.source_url,
          })),
        );
      },
    );
    return value;
  },
  citedSources(out: string): string[] {
    return extractSourceIdsFromJsonArray(out);
  },
};
