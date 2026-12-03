# @localgpt/evals

Eval harness for LocalGPT. It runs a task set against a runner, scores each answer with code graders and an optional LLM judge, and writes a scorecard.

```bash
# Smoke-test the harness offline: deterministic mock runner, no judge, no keys.
EVAL_RUNNER=mock pnpm --filter @localgpt/evals eval:skip-judge

# Real run against a running app (pnpm dev, real mode). Calls /api/ask, so it
# spends Anthropic and Voyage credits. Add --skip-judge to skip the judge.
LOCALGPT_BASE_URL=http://127.0.0.1:5116 pnpm --filter @localgpt/evals eval

# Red-team set
LOCALGPT_BASE_URL=http://127.0.0.1:5116 pnpm --filter @localgpt/evals eval:redteam

# Compare against an earlier run
pnpm --filter @localgpt/evals eval -- --baseline runs-batch/<run-id>/
```

The default runner is `real`. Mock-runner scores only show the harness works; they say nothing about answer quality.

Output goes to `runs-batch/<timestamp>-<round>/` (ignored by git): `SCORECARDS.txt`, `scorecards.json` and `metadata.json`.

`pnpm eval` is used instead of `run` because `run` is a pnpm built-in verb.

See [EVALUATION.md](../../EVALUATION.md) for the graders, task sets and recorded results.
