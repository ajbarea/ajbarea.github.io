# IMPL

## Branch test/no-live-targets: no test can reach real files

- **Slice** (test setup only): `vitest.setup.ts` drops inherited `GIT_*` variables; `vitest.config.ts` plants dead ones, so a missing drop fails.
- **Verify**: `npx vitest run app/utils/__tests__/auto-translate.test.ts`
- **Next**: PR, a fresh Opus review until one is clean, merge.

The current slice only. Long-term rules and the i18n decisions live in [ROADMAP.md](ROADMAP.md).

## Now (2026-12-23): study wording (`fix/study-wording`)

- **Done:**
  - The house-style study reads as a pre-registered study with a manuscript in preparation, in all four
    locales and both résumé PDFs; its id is `house-style-study`.
  - Four descriptions changed in #193 are recorded as current in `{ja,zh}.source-hashes.json`.
- **Next:** merge, then check the résumé page and both PDFs on the live site.
- **Open:** the projects gallery from the portfolio's single source (#161); #194, #195.

## Verify

- `make lint`, `make test-unit`, `make build`.
- `make test-e2e` after the build, with port 3000 free.
