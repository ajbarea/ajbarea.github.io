<div align="center">

# Multilingual Nuxt Portfolio

_A multilingual Nuxt 4 portfolio with prerendered SEO, dual industry/research resume views, and a local-LLM translation pipeline. Fork it and make it your own._

[![Nuxt](https://img.shields.io/badge/Nuxt-4-00DC82?style=flat-square&logo=nuxt&logoColor=white)](https://nuxt.com)
[![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat-square&logo=vue.js&logoColor=white)](https://vuejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Deploy](https://github.com/ajbarea/ajbarea.github.io/actions/workflows/deploy.yml/badge.svg)](https://github.com/ajbarea/ajbarea.github.io/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

**Live demo: [ajbarea.github.io](https://ajbarea.github.io/)**
**Languages: English · Español · 日本語 · 中文**

</div>

---

## What is this?

A multilingual Nuxt 4 portfolio you can fork and make your own: four languages with prerendered `hreflang` SEO, a filterable project gallery, and dual industry/research resume views. The live demo is [ajbarea.github.io](https://ajbarea.github.io/).

The full content surface lives in `i18n/locales/*.json`, and structured data (profile, projects, timeline, publications, and so on) in `app/data/`. Swapping in your own content is mostly editing those files; adding a new language is a one-line config edit plus a translation file.

---

## Features

- **Four locales:** English (canonical), Spanish (hand-authored), Japanese, Simplified Chinese
- **Project gallery:** 15 curated projects, filterable by AI/ML, Federated Learning, Full-Stack, Robotics, Hackathon
- **Dual resume views:** toggle between Industry and Research with separate experience streams
- **Photo gallery:** PhotoSwipe lightbox over local WebP images and short video clips
- **Contact:** email with click-to-copy, no form and no third-party relay
- **Palette Studio:** light, dark or system mode, named color themes, a hue dial, and tinted, black or neutral surfaces
- **16 prerendered routes:** 4 per locale via static-site generation
- **SEO:** `hreflang` on every page, self-pointing canonicals, `og:locale` alternates, a generated sitemap
- **Feeds:** recent activity as `/rss.xml` and `/atom.xml`
- **Reduced-motion** respected by the typewriter and text-scroller
- **Local-LLM translation pipeline:** `scripts/auto-translate.mjs` calls Qwen2.5-7B via Ollama, validates placeholders, writes a reviewable draft

---

## Tech Stack

| Layer         | Choice                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Framework     | [Nuxt 4](https://nuxt.com) (static-site generation)                                              |
| UI            | [Vue 3](https://vuejs.org) + [Tailwind CSS v4](https://tailwindcss.com)                          |
| Language      | [TypeScript](https://www.typescriptlang.org/) (strict)                                           |
| i18n          | [@nuxtjs/i18n v10](https://i18n.nuxtjs.org/) with `prefix_except_default` strategy               |
| Content       | [@nuxt/content](https://content.nuxt.com/), wired but unused while /blog is withdrawn            |
| Images        | Local WebP under `public/images/`, served static (no CDN)                                        |
| Gallery       | [PhotoSwipe v5](https://photoswipe.com/) with dynamic captions                                   |
| State         | [Pinia](https://pinia.vuejs.org/)                                                                |
| Translation   | Local [Qwen2.5-7B-Instruct](https://ollama.com/library/qwen2.5) via [Ollama](https://ollama.com) |
| Testing       | [Vitest](https://vitest.dev/) (unit) + [Playwright](https://playwright.dev/) (e2e)               |
| Lint / format | [ESLint](https://eslint.org/) + [Prettier](https://prettier.io/)                                 |
| Deploy        | GitHub Actions → GitHub Pages on Node 24                                                         |

---

## Quick Start

### 1. Install

```bash
git clone https://github.com/ajbarea/ajbarea.github.io.git
cd ajbarea.github.io
npm install
```

### 2. Develop

```bash
npm run dev      # dev server with HMR at http://localhost:3000
```

### 3. Build

```bash
npm run generate    # static-site generation → .output/public/
npm run preview     # serve the built site locally
```

---

## Make it yours

Fork the repo, then edit content. The framework code stays as it is:

- **Profile, projects, experience, publications:** `app/data/*.ts` (typed; the gallery, resume, and Recent Activity all read from here).
- **All visible copy:** `i18n/locales/en.json` is canonical; translate the others by hand or with `scripts/auto-translate.mjs`.
- **Images:** swap the image paths in `app/data/*`; files live under `public/images/`.
- **Deploy:** push to `main`; GitHub Actions builds and publishes to GitHub Pages.

---

## Project Structure

```
ajbarea.github.io/
├── app/
│   ├── assets/styles/          # global CSS + design tokens
│   ├── components/
│   │   ├── home/               # AuthorCard, ExperienceTimeline, ActivityHighlights, ExpertiseGrid, ContactSection, ...
│   │   ├── projects/           # ProjectCard, ProjectFilter, ProjectModal
│   │   ├── resume/             # ExperienceList, EducationCard, PublicationList, SkillsGrid, ResumeViewToggle
│   │   ├── layout/             # TheNavigation, TheFooter, LanguageSelector, PaletteStudio, ...
│   │   └── ui/                 # ToastContainer, OrcidIcon, ScholarIcon
│   ├── composables/            # useTypewriter, useClipboard, useToast
│   ├── data/                   # profile, projects, timeline, publications, hackathons, conferences, workshops, highlights, gallery, ...
│   ├── pages/                  # index, projects, resume, gallery (blog withdrawn)
│   ├── stores/                 # Pinia stores
│   └── types/                  # TypeScript interfaces
├── content/articles/           # placeholder drafts; /blog is not built or indexed
├── i18n/locales/               # en.json, es.json, ja.json, zh.json
├── public/                     # static assets, PDFs, favicons
├── scripts/                    # audit, hero-card composition, auto-translate, README and name checks
├── server/                     # RSS and Atom feed routes
├── e2e/                        # Playwright specs
├── nuxt.config.ts              # i18n locales, image format, SEO base URL
├── ROADMAP.md                  # long-term plan, design and i18n rules
└── IMPL.md                     # the current slice of work
```

---

## Internationalization

The portfolio ships in four locales with bidirectional `hreflang` linking and self-pointing canonicals on every page. Adding a new locale is a three-step recipe.

### 1. Author the translation file

Copy `i18n/locales/en.json` to `i18n/locales/{code}.json` and translate every value. Preserve placeholders like `{name}`, `{title}`, `{category}` exactly, and keep the vue-i18n escape `{'@'}` intact (it renders as a literal `@` in email-like strings).

### 2. Or generate a draft via local Qwen

Requires [Ollama](https://ollama.com) installed and `qwen2.5:7b-instruct` pulled.

```bash
node scripts/auto-translate.mjs --target {es|ja|zh} --dry-run  # list the keys that need work
node scripts/auto-translate.mjs --target {es|ja|zh}            # write the draft
node scripts/auto-translate.mjs --target {ja|zh} --accept      # promote the reviewed draft
```

The script walks `en.json` recursively, calls Qwen for each string, validates that every placeholder survived the round-trip, retries up to 3× on failure, and writes a gitignored `{target}.draft.json`. It translates only keys whose English changed since their translation was made: the committed `{target}.source-hashes.json` records, per key, a hash of the English each translation came from (like gettext's `#| msgid`) and a hash of the translation that record vouches for, so it stops speaking for a key once someone edits its translation. Git history also counts: a translation committed by hand together with the English it matches (say, a new or reworded key translated in a feature PR) is current even if nobody updated that record, while a commit made by `--accept` keeps the record's verdict, so a key it flagged stale is still retranslated. Where both the committed locale and the draft are current for a key, the committed value wins; a replaced draft is kept as `{target}.backup-*.draft.json`. Diff the draft against your committed locale, then promote it with `--accept`, which also updates that record. `--accept` is a 3-way merge against the state the draft was written from: your edits in the draft land, committed fixes made since then survive, a key changed on both sides is refused and listed, and uncommitted edits to `{target}.json` block it. When the English changed but the committed translation still fits, so `{target}.json` does not change, run `--mark-current <key,...>` so it is not retranslated. Quality varies by language: Spanish is hand-authored; Mandarin needed ~15 surgical fixes on top of the draft; Japanese needed substantial rewrites because Qwen-7B mixed CJK scripts and leaked tokens from other languages.

### 3. Register the locale

```ts
// nuxt.config.ts
i18n: {
  locales: [
    { code: 'en', language: 'en', file: 'en.json', name: 'English' },
    { code: 'es', language: 'es', file: 'es.json', name: 'Español' },
    { code: 'ja', language: 'ja', file: 'ja.json', name: '日本語' },
    { code: 'zh', language: 'zh-CN', file: 'zh.json', name: '中文' }
    // add your locale here
  ]
}
```

The `LanguageSelector` component picks up the new locale automatically from the dynamic locale list. `hreflang`, `canonical`, and `og:locale` tags update via `useLocaleHead({ seo: true })` on each page, so no code changes are required.

The i18n rules this site learned the hard way are in [`ROADMAP.md`](ROADMAP.md).

---

## Development

```bash
npm run dev          # dev server with HMR
npm run generate     # static-site generation
npm run preview      # serve the built site locally
npm run lint         # ESLint over the full repo
npm run format       # Prettier auto-format
npm run test:unit    # Vitest (component + composable unit tests)
npm run test:e2e     # Playwright end-to-end suite
```

For full pre-push validation, `./lint.sh` runs format, lint, npm audit, unit tests, build, and e2e in sequence.

---

## Deployment

Pushes to `main` trigger `.github/workflows/deploy.yml`, which runs `npm ci` and `npm run generate` on Node 24, then deploys `.output/public/` to GitHub Pages via the official Pages actions. The first run after a new locale lands prerenders the additional routes (4 per locale) automatically.

---

## License

[MIT](LICENSE)

---

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/images/brand-white.png">
  <img src="public/images/brand.png" alt="" height="16" />
</picture>&nbsp;&nbsp;2026 <a href="https://ajbarea.github.io/">AJ Barea</a>

</div>
