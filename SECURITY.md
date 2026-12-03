# Security

LocalGPT is a local learning project. It binds to 127.0.0.1 on port 5116 and has no accounts, no authentication and no hosted deployment. Do not expose it through a tunnel or a public host, especially in real mode, where every question spends Anthropic and Voyage credits.

## What it defends against

- **Direct prompt injection.** A Claude Haiku classifier labels each question, and every earlier user turn, before the answering model sees it. It fails closed: if the classifier is unreachable, the request is refused.
- **Indirect prompt injection.** Retrieved text is wrapped in `[RETRIEVED <nonce>]` markers with a fresh random nonce per request. The system prompt treats only markers carrying that nonce as data boundaries, so a counterfeit close-marker planted in retrieved content does not match. See `apps/web/lib/retrieved-markers.ts`.
- **Ungrounded answers.** The system prompt limits answers to retrieved text and tool results and requires a sources line. A Haiku check compares each answer with its sources. It blocks on the agent path. On the streamed path it only records a verdict, and only answers it passes are written to the semantic cache, so a failing answer is not replayed to later users.
- **Runaway cost.** Questions are capped at 1,000 characters and history at 6 turns and 8,000 characters. The agent stops after 5 steps or $0.05. With Upstash Redis configured, a per-IP limit and a daily dollar cap apply; without Redis they are off.
- **Junk writes.** The only write is `/api/booking`. It validates input with Zod, limits each IP to 5 bookings an hour (with Redis), accepts dates up to 90 days ahead and deduplicates repeats on a unique index.

## Known gaps

- Agent tool inputs are passed to `tool.run` without checking them against the tools' Zod schemas.
- The input classifier reads attacker-written text and is one layer, not a guarantee.
- Merchant tool results reach the model as JSON without nonce markers.
- A streamed answer cannot be retracted after the output check fails.
- The rate limiter trusts the first `X-Forwarded-For` value, which is only safe behind a proxy that sets it.
- `/api/booking` has no authentication.
- The local Supabase service-role key bypasses row-level security; the server uses it for all database access.
- Row-level security from the original platform (migration 0010) lets a merchant owner update any column of their own `merchants` row, including `status` and `sponsor_tier`, with no column grant or trigger to stop it. Nothing in this repo signs users in, so the policy is unused here; restrict it before adding authenticated access.

## Secrets

Keys belong in `apps/web/.env.local`, which git ignores. [.env.example](.env.example) lists every variable with no values. Telemetry, when enabled, sends a hash of the question and of the IP address to PostHog, not the raw text.

## Reporting a problem

Open a GitHub issue for bugs. For something exploitable, contact the maintainer privately through the details on their GitHub profile and leave keys and exploit detail out of public issues. There is no hosted service, so a report concerns the code only.
