// get_tides tool -- Admiralty UKHO tidal events for Weymouth.
//
// Spec sec.4: agent-callable tool when the user asks about tides, low tide,
// beach safety, harbour timing. Cached 1 hour per date via the Phase 3
// tool-result cache -- tide events are extremely stable predictions, the
// hour TTL only matters to absorb traffic spikes around peak query times.
//
// API: https://admiraltyapi.azure-api.net/uktidalapi/api/V1/Stations/<id>/TidalEvents
// Auth: header `Ocp-Apim-Subscription-Key: <ADMIRALTY_API_KEY>`.
// Station: 0517A = Weymouth tide gauge.
//
// Soft-fail: any fetch failure returns "tides unavailable (<status>)" so the
// agent can degrade gracefully.
//
// Note: ADMIRALTY_API_KEY arrives later; with the key blank the API
// returns 401 and soft-fail kicks in.
//
// Refs: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4, sec.7.

import { z } from "zod";
import { withToolCache } from "../tool-result-cache";

const WEYMOUTH_STATION_ID = "0517A";
const TTL_SECONDS = 60 * 60;

export const getTidesInputSchema = z.object({
  date: z.string().describe("ISO date YYYY-MM-DD"),
});

export type GetTidesInput = z.infer<typeof getTidesInputSchema>;

interface AdmiraltyTidalEvent {
  EventType?: "HighWater" | "LowWater";
  DateTime?: string;
  Height?: number;
}

export const getTidesTool = {
  name: "get_tides" as const,
  description:
    "Get high/low tide times at Weymouth for a given date. Returns a short summary like 'High tide at 06:42 (2.1m); Low tide at 12:55 (0.3m); ...'. Use when the user asks about tides, low tide, beach safety, harbour timing. Do NOT use for weather/temperature -- use get_weather for that.",
  inputSchema: getTidesInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      date: {
        type: "string",
        description: "ISO date YYYY-MM-DD",
      },
    },
    required: ["date"],
  },
  async run({ date }: GetTidesInput): Promise<string> {
    const { value } = await withToolCache(
      "get_tides",
      { date },
      TTL_SECONDS,
      async () => {
        // encodeURIComponent on date: it arrives from the model via tool input;
        // raw interpolation would let an adversarial agent inject query-param
        // fragments. Zod schema bounds the type but not the contents.
        const url = `https://admiraltyapi.azure-api.net/uktidalapi/api/V1/Stations/${WEYMOUTH_STATION_ID}/TidalEvents?duration=1&date=${encodeURIComponent(date)}`;
        let res: Response;
        try {
          res = await fetch(url, {
            headers: {
              "Ocp-Apim-Subscription-Key": process.env.ADMIRALTY_API_KEY ?? "",
            },
          });
        } catch {
          return "tides unavailable (network error)";
        }
        if (!res.ok) return `tides unavailable (${res.status})`;
        let events: AdmiraltyTidalEvent[];
        try {
          events = (await res.json()) as AdmiraltyTidalEvent[];
        } catch {
          return "tides unavailable (parse error)";
        }
        if (!Array.isArray(events) || events.length === 0) {
          return `no tide events found for ${date}`;
        }
        const summary = events
          .filter((e) => typeof e.DateTime === "string" && e.DateTime.startsWith(date))
          .map((e) => {
            const label = e.EventType === "HighWater" ? "High" : "Low";
            const time = (e.DateTime ?? "").slice(11, 16);
            const height = typeof e.Height === "number" ? e.Height.toFixed(1) : "?";
            return `${label} tide at ${time} (${height}m)`;
          })
          .join("; ");
        return summary || `no tide events found for ${date}`;
      },
    );
    return value;
  },
  citedSources(): string[] {
    return [];
  },
};
