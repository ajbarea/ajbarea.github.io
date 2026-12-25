# IMPL

## Branch fix/gallery-video-pause: Escape works from the video controls

- **Slice:** `app/utils/gallery-video.ts` closes the lightbox on the browser's close request, and
  moves focus off a video whose slide is left. Two tests in `e2e/gallery.spec.ts` hold it.
- **Verify**: `make build`, then `npx playwright test gallery.spec.ts` with port 3000 free.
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
