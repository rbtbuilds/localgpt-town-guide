// get_weather tool -- Met Office DataPoint forecast for Weymouth.
//
// Spec sec.4: tool the agent may call when the user asks about weather,
// rain, sun, wind, temperature. Returns a short prose summary the model can
// quote directly. Cached 5 minutes per (date, time-of-day) via the Phase 3
// tool-result cache.
//
// API: https://datapoint.metoffice.gov.uk/public/data/val/wxfcs/all/json/
// Auth: ?key=<MET_OFFICE_API_KEY>. Coords for Weymouth: 50.6098, -2.4528.
// Forecast model returns 3-hourly slices in `SiteRep.DV.Location.Period`,
// each Period being one day with `Rep[]` slices keyed by minutes-from-
// midnight in the `$` field (legacy XML-attribute convention from when the
// payload was XML).
//
// Soft-fail: returns a human-readable "weather unavailable" string on any
// fetch failure so the agent can still answer "I can't reach the forecast
// right now -- here's what we know in general about Weymouth weather...".
//
// Note: MET_OFFICE_API_KEY arrives later; with the key blank the fetch
// will 401 and the soft-fail path kicks in.
//
// Refs: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.4, sec.7.

import { z } from "zod";
import { withToolCache } from "../tool-result-cache";

const WEYMOUTH_LAT = 50.6098;
const WEYMOUTH_LON = -2.4528;
const TTL_SECONDS = 5 * 60;

export const getWeatherInputSchema = z.object({
  when: z
    .string()
    .describe("ISO date YYYY-MM-DD; the day the user is asking about"),
  time_of_day: z
    .enum(["morning", "afternoon", "evening", "night"])
    .optional()
    .describe("optional time-of-day window; default is the next available slice"),
});

export type GetWeatherInput = z.infer<typeof getWeatherInputSchema>;

interface MetOfficeRep {
  $?: string; // minutes-from-midnight as string
  T?: string; // temperature C
  S?: string; // wind speed mph
  D?: string; // wind direction (compass)
  W?: string; // weather type code (string)
  Pp?: string; // % chance of precipitation
}

interface MetOfficePeriod {
  type?: string;
  value?: string; // e.g. "2026-05-28Z"
  Rep?: MetOfficeRep[];
}

interface MetOfficeResponse {
  SiteRep?: {
    DV?: {
      Location?: {
        Period?: MetOfficePeriod[];
      };
    };
  };
}

export const getWeatherTool = {
  name: "get_weather" as const,
  description:
    'Get the Weymouth weather forecast for a given date and rough time of day. Returns a short prose summary (e.g. "12C, light rain in the afternoon"). Use when the user asks about weather, rain, sun, wind, temperature. Do NOT use for tides -- use get_tides for that.',
  inputSchema: getWeatherInputSchema,
  jsonSchema: {
    type: "object" as const,
    properties: {
      when: {
        type: "string",
        description: "ISO date YYYY-MM-DD; the day the user is asking about",
      },
      time_of_day: {
        type: "string",
        enum: ["morning", "afternoon", "evening", "night"],
        description: "optional time-of-day window",
      },
    },
    required: ["when"],
  },
  async run(args: GetWeatherInput): Promise<string> {
    const { value } = await withToolCache(
      "get_weather",
      args,
      TTL_SECONDS,
      async () => {
        const key = process.env.MET_OFFICE_API_KEY ?? "";
        const url = `https://datapoint.metoffice.gov.uk/public/data/val/wxfcs/all/json/${WEYMOUTH_LAT},${WEYMOUTH_LON}?res=3hourly&key=${encodeURIComponent(key)}`;
        let res: Response;
        try {
          res = await fetch(url);
        } catch {
          return "weather unavailable (network error)";
        }
        if (!res.ok) return `weather unavailable (${res.status})`;
        let json: MetOfficeResponse;
        try {
          json = (await res.json()) as MetOfficeResponse;
        } catch {
          return "weather unavailable (parse error)";
        }
        const periods = json?.SiteRep?.DV?.Location?.Period ?? [];
        const target = periods.find((d) => d.value?.startsWith(args.when));
        if (!target) return `no forecast for ${args.when}`;
        const reps = target.Rep ?? [];
        const pick = pickByTimeOfDay(reps, args.time_of_day);
        if (!pick) return "no forecast for that time";
        const tod = args.time_of_day ? ` ${args.time_of_day}` : "";
        return `Weymouth ${args.when}${tod}: ${pick.T ?? "?"}C, wind ${pick.S ?? "?"} mph from ${pick.D ?? "?"}, ${weatherTypeLabel(pick.W ?? "")}, ${pick.Pp ?? "?"}% chance of rain.`;
      },
    );
    return value;
  },
  citedSources(): string[] {
    return [];
  },
};

function pickByTimeOfDay(
  reps: MetOfficeRep[],
  tod?: string,
): MetOfficeRep | undefined {
  if (reps.length === 0) return undefined;
  if (!tod) return reps[0];
  const ranges: Record<string, [number, number]> = {
    morning: [6, 12],
    afternoon: [12, 18],
    evening: [18, 22],
    night: [22, 30],
  };
  const range = ranges[tod] ?? [0, 24];
  const [lo, hi] = range;
  return reps.find((r) => {
    const min = Number(r.$ ?? "0");
    if (!Number.isFinite(min)) return false;
    const h = Math.floor(min / 60);
    return h >= lo && h < hi;
  });
}

// Met Office weather-type codes. Full list at
// https://www.metoffice.gov.uk/services/data/datapoint/code-definitions
// We map the common ones; unknown codes return "code N" so the model can
// still surface a numeric signal.
function weatherTypeLabel(w: string): string {
  const map: Record<string, string> = {
    "0": "clear",
    "1": "sunny",
    "2": "partly cloudy (night)",
    "3": "partly cloudy",
    "5": "mist",
    "6": "fog",
    "7": "cloudy",
    "8": "overcast",
    "9": "light rain shower (night)",
    "10": "light rain shower",
    "11": "drizzle",
    "12": "light rain",
    "13": "heavy rain shower (night)",
    "14": "heavy rain shower",
    "15": "heavy rain",
    "16": "sleet shower (night)",
    "17": "sleet shower",
    "18": "sleet",
    "19": "hail shower (night)",
    "20": "hail shower",
    "21": "hail",
    "22": "light snow shower (night)",
    "23": "light snow shower",
    "24": "light snow",
    "25": "heavy snow shower (night)",
    "26": "heavy snow shower",
    "27": "heavy snow",
    "28": "thunder shower (night)",
    "29": "thunder shower",
    "30": "thunder",
  };
  return map[w] ?? `code ${w}`;
}
