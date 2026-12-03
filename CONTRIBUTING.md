# Contributing

This is a personal portfolio project, so changes are reviewed when time allows. Issues and small pull requests are welcome.

Before opening a pull request:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

These run without keys; tests mock Anthropic, Voyage, Supabase and Redis. If a change affects answers, say whether you ran the real-mode evals (`pnpm eval`, `pnpm eval:redteam`) and include the scorecard summary. Mock-runner results do not count as quality evidence.

Keep the corpus to public places. Do not add real businesses, personal data or keys to the repository. Use ASCII punctuation in code files.
