# Changelog

## Unreleased

First public version, extracted from a private project.

- Ask page with streamed, cited answers and a keyless demo mode.
- `/api/ask` pipeline: rate limit and daily cap, Haiku input guardrail, semantic cache, intent router, linear RAG (voyage-3, pgvector, rerank-2, Sonnet), agent loop with seven tools, Haiku output check.
- Per-request nonce markers around retrieved text.
- `/api/booking` with validation, a per-IP limit and idempotent inserts.
- Eight public-places guide pages, a Markdown loader and chunker, and a local Supabase setup on ports 55160 to 55169.
- Eval harness with code graders, an LLM judge and 45 tasks.
- The streamed answer path caches only answers that pass the output check (the private version cached them regardless).
- Removed from the private version: sign-up, billing, CMS, merchant portal, Sentry, business data and git history.
