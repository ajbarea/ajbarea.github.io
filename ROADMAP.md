# ajbarea.github.io — Roadmap

Long-horizon plan for the portfolio. Session-by-session execution lives in [IMPL.md](IMPL.md). Most of the surface ships through `app/data/*.ts` content files; engineering work is the smaller share.

When a roadmap item ships, its scope block here is removed; git and the merged pull requests hold the record. What's _currently active_ lives in IMPL.md.

---

## Polish

- **Light-mode thumbnail treatment — resolved.** Dark-native thumbnails looked harsh on the light theme. The light-mode gallery-frame (hairline inset ring + soft inset shadow, near-invisible in dark) shipped 2026-05-25 as the non-asset fix, and **AJ confirmed it looks great** — so per-theme light image variants are **not planned**. Reference only if ever revisited: extend `Project` in `app/types/index.ts` with `thumbnailUrlLight?: string`, consume `useThemeStore().isDark` in ProjectCard's computed thumbnail, fall back to `thumbnailUrl`; reverted commit `cc00cb5` has the exact wiring + tests.
- **Blog content (first post).** `/blog` is withdrawn: the pages exist in `app/pages/blog/`, but every `/blog` URL redirects to home, because `content/articles/` holds only placeholder drafts. When a real post exists, remove the redirects and restore the prerender route, the nav link and the sitemap entry together (see the comments in `nuxt.config.ts`).

---

## Future / unprioritized backlog

- **Per-project page enrichment.** The 2026-05-21 PR (#10) added clickable cards opening detail modals + filter tags including Hackathon. The modals now carry screenshots and docs links; tying each project to its papers is still open. Lower priority than the polish items above.

---

## Cross-cutting invariants

- **README claim assertions stay green.** The 2026-05-12 PR (#7) added a CI check asserting README's project-gallery claims match the data files. Both the registry of fragile claims and the CI assertion are load-bearing — don't let either silently fall out of sync when new data is added.
- **Sister parity on action pins.** Dependabot (`github-actions` ecosystem) now proposes action bumps per-repo; `/techne:sisters` verifies the fleet hasn't drifted between merges. Pins should still converge across sisters even though each repo's bump PR lands on its own schedule.
- **YAGNI-refactored.** The portfolio's framework substrate (Nuxt 4, Vue 3, Tailwind 4, Pinia, Nuxt Content, @nuxtjs/i18n) evolves faster than this site does. Before hand-rolling a feature, check whether the framework already ships the primitive — and conversely, don't avoid shape decisions waiting on capability you can already see arriving (the auto-translate pipeline using local Qwen2.5 over Ollama is the working example). Cross-sister mirror.
- **Stale-assumption audit.** Whenever Nuxt, Vue, Tailwind, or one of the Nitro / Vite plugins ships a major version, audit which workarounds in `app/` exist to compensate for a now-closed gap. The `@nuxtjs/i18n` v10 AST gotcha (`tm()` returning `[object Object]`), the `<NuxtLink>` non-localizing pattern, the `restructureDir` v9-vs-v10 mismatch — all are scaffolding that should unwind when upstream clears the friction. Cross-sister mirror.

- **Sitemap + robots are generated, not static.** `@nuxtjs/sitemap` (i18n-aware — emits `xhtml:link` hreflang alternates across en/es/ja/zh) and `@nuxtjs/robots` own `/sitemap_index.xml` and `/robots.txt`, auto-built from the prerendered routes. The old hand-maintained `public/sitemap.xml` (5 stale routes, `lastmod` frozen 2025-12-15) + `public/robots.txt` were deleted 2026-05-25. Don't re-add static files under `public/` with those names — they'd shadow the generated output and silently rot. research(2026-05): chose the two discoverability modules over the `@nuxtjs/seo` umbrella (which also bundles og-image/satori, link-checker, schema-org) to keep the build surface focused.

- **Images are static WebP in plain `<img>` tags.** GitHub Pages runs no image server, so `@nuxt/image`'s `/_ipx/` URLs return 404 there. Put WebP files under `public/images/`, and after any image change check in a browser that `naturalWidth > 0`.

### i18n rules (`@nuxtjs/i18n` v10)

- `tm('foo.array')` returns message AST nodes, not strings: resolve each entry with `rt(item)` (see `app/pages/resume.vue`).
- `<NuxtLink to="/projects">` keeps the unprefixed path on `/es/`: use `:to="localePath('/projects')"`. `<NuxtLinkLocale>` was not auto-imported reliably, so `useLocalePath()` is the pattern here.
- `useHead` with `t()` takes the function form (`useHead(() => ({ ... }))`), or the head does not react to the locale.
- Keep `detectBrowserLanguage.redirectOn: 'root'`. With `'no_prefix'` the locale context is lost during prerendering and every `/{lang}/*.html` renders English. With `'root'`, only `/` redirects to the visitor's language, and any other URL renders the language in its path.
- Locale files stay in `i18n/locales/`, the module's default; `restructureDir: false` broke path resolution.
- Drafts from Qwen2.5-7B are never shipped unread. Mandarin needed about 15 fixes. Japanese needed about half its strings rewritten: the model mixed CJK scripts, leaked Vietnamese words and echoed the prompt. For a larger Japanese volume, use a stronger model or a native reader.
- **Declined 2026-05-27:** translating the Zensical docs sites, and an i18n mode for `techne:docs-site` that only served it. Developer docs showed no non-English audience and no way to verify the translations. Reopen only on non-English traffic. If reopened, note that `navigation.instant` does not work with the theme's language switcher.
- research(2026-05): `@nuxtjs/i18n` was kept over `nuxt-i18n-micro` (v3.18.0), which lacked parity on static prerendering and `switchLocalePath`. Selector placement follows [Smashing Magazine](https://www.smashingmagazine.com/2022/05/designing-better-language-selector/) and [USWDS](https://designsystem.digital.gov/components/language-selector/).
