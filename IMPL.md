# IMPL

The current slice only. Long-term rules and the i18n decisions live in [ROADMAP.md](ROADMAP.md).

## Now (2026-12-23): upkeep sweep (`chore/sweep-1223`)

- **Done:**
  - Site facts corrected against each project's repo, in all four locales.
  - README, ROADMAP, this file and `.claude/skill-context.md` match the code; the README's page count
    is now checked against `app/pages/`.
  - e2e tests block third-party hosts and no longer retry.
  - zizmor and actionlint run in CI (`.github/workflows/zizmor.yml`).
- **Next:** merge, then check the changed cards on the live site.
- **Open:** the projects gallery from the portfolio's single source (#161).

## Verify

- `make lint`, `make test-unit`, `make build`.
- `make test-e2e` after the build, with port 3000 free.
