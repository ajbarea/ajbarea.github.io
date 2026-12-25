# IMPL

## Branch fix/gallery-video-pause: Escape works from the video controls

- **Slice:** `app/utils/gallery-video.ts` closes the lightbox on the browser's close request, moves
  focus off a video whose slide is left, and returns focus to the opening tile when the lightbox
  goes away with the focus still inside it. Tests in `e2e/gallery.spec.ts` hold each of these.
- **Verify**: `make build`, then `npx playwright test gallery.spec.ts` with port 3000 free.
- **Next**: a fresh Opus review of the focus fix, then merge.

The current slice only. Long-term rules and the i18n decisions live in [ROADMAP.md](ROADMAP.md).

## Verify

- `make lint`, `make test-unit`, `make build`.
- `make test-e2e` after the build, with port 3000 free.
