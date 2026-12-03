// Daily cost kill-switch + per-IP rate-limit. Both back the spec's hard
// ceilings (sec.10) and burn into Upstash Redis.
//
// Kill switch: a per-day USD counter (key cost:<YYYY-MM-DD>) incremented by
// recordCost() after each LLM call resolves. dailyKillSwitchActive() returns
// true once the counter crosses LOCALGPT_DAILY_CAP_USD (default 50).
//
// Rate-limit: two fixed windows per IP -- 100 queries/hour and 500/day. We
// fail-open on Redis outage (the route handler swallows the throw and lets
// the request through) -- a hard ceiling is for cost protection, not
// security. Security guards are upstream (input guardrail).
//
// Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.10.

import { Ratelimit } from "@upstash/ratelimit";
import { redis } from "./cache";

const DAILY_CAP_USD = Number(process.env.LOCALGPT_DAILY_CAP_USD ?? "50");

function isoDay(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function recordCost(usd: number): Promise<void> {
  if (!Number.isFinite(usd) || usd <= 0) return;
  try {
    await redis.incrbyfloat(`cost:${isoDay()}`, usd);
  } catch {
    // soft-fail: caching/accounting is an optimisation; the request already
    // succeeded. Under-reported cost is recoverable; a 500 here would not be.
  }
}

export async function dailyKillSwitchActive(): Promise<boolean> {
  try {
    const raw = await redis.get<number | string>(`cost:${isoDay()}`);
    const spent = Number(raw ?? 0);
    if (!Number.isFinite(spent)) return false;
    return spent >= DAILY_CAP_USD;
  } catch {
    // soft-fail: Redis outage should not trigger the kill-switch (false)
    // -- security/cost ceiling matters less than uptime here.
    return false;
  }
}

const perHour = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(100, "1 h"),
  prefix: "rl:hour",
});

const perDay = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(500, "24 h"),
  prefix: "rl:day",
});

export async function checkRateLimit(
  ip: string,
): Promise<{ ok: boolean; reason?: string }> {
  const h = await perHour.limit(ip);
  if (!h.success) return { ok: false, reason: "rate_limit_hour" };
  const d = await perDay.limit(ip);
  if (!d.success) return { ok: false, reason: "rate_limit_day" };
  return { ok: true };
}
