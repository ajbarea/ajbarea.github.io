import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// @ts-expect-error: plain .mjs script without type declarations
import * as mod from '../../../scripts/auto-translate.mjs'

const tempDirs: string[] = []

const baseEn = {
  nav: { home: 'Home', about: 'About', projects: 'Projects' },
  hero: { title: 'Original Title' }
}
const baseJa = {
  nav: { home: 'ホーム', about: '概要', projects: 'プロジェクト' },
  hero: { title: '元のタイトル' }
}

function writeJson(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

function readJson(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function git(dir: string, ...args: string[]) {
  execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
}

// A repo whose first commit holds en.json + a ja.json translated from it.
function makeTempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'auto-translate-test-'))
  tempDirs.push(dir)
  const localesDir = join(dir, 'i18n', 'locales')
  mkdirSync(localesDir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  git(dir, 'config', 'commit.gpgsign', 'false')
  writeJson(join(localesDir, 'en.json'), baseEn)
  writeJson(join(localesDir, 'ja.json'), baseJa)
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  return { dir, localesDir }
}

// Look up `a.b` / `list[0]` in a tree.
function at(tree: unknown, path: string): unknown {
  return path
    .split(/\.|\[(\d+)\]/)
    .filter(Boolean)
    .reduce((t: unknown, k) => (t as Record<string, unknown> | undefined)?.[k], tree)
}

// A committed map vouching that each value in `ja` came from the English in `en`
// (or from `sources[path]` where given).
function mapOf(en: unknown, ja: unknown, sources: Record<string, string> = {}) {
  return mod.sourceMapTree(
    en,
    (p: string) => sources[p] ?? mod.sha(at(en, p)),
    (p: string) => at(ja, p)
  )
}

function commitAll(dir: string, message: string) {
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', message)
}

async function run(
  dir: string,
  localesDir: string,
  opts: { dryRun?: boolean; fresh?: boolean; fail?: string[] } = {}
) {
  const translated: string[] = []
  const result = await mod.runAutoTranslate({
    target: 'ja',
    rootDir: dir,
    localesDir,
    dryRun: opts.dryRun ?? false,
    fresh: opts.fresh ?? false,
    translateFn: async (source: string, _lang: string, path: string) => {
      translated.push(path)
      return opts.fail?.includes(path) ? null : `JA:${source}`
    }
  })
  return { translated, result }
}

function backups(localesDir: string) {
  return readdirSync(localesDir)
    .filter((n) => n.startsWith('ja.backup-') && n.endsWith('.draft.json'))
    .sort()
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

it('no variable that points git at another repository reaches a test', () => {
  expect(Object.keys(process.env).filter((name) => name.startsWith('GIT_'))).toEqual([])
})

describe('auto-translate source tracking (#151)', () => {
  it('a clean tree translates nothing and reuses every committed key', async () => {
    const { dir, localesDir } = makeTempRepo()
    const { translated, result } = await run(dir, localesDir, { dryRun: true })
    expect(translated).toEqual([])
    expect(result.translatedPaths).toEqual([])
    expect(result.reusedCount).toBe(4)
  })

  it('one edited English key translates exactly that key', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['hero.title'])
    expect(result.reusedCount).toBe(3)
    expect(existsSync(join(localesDir, 'ja.draft.json'))).toBe(false)
    expect(existsSync(join(localesDir, 'ja.hashes.json'))).toBe(false)
  })

  // ja.json was translated from older English than the committed en.json.
  it('retranslates a committed key whose English changed in a later commit (no map: git history)', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'Committed Newer Title' } })
    commitAll(dir, 'reword the hero title without retranslating ja')
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['hero.title'])
  })

  it('retranslates a committed key whose recorded source hash is out of date (committed map)', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.source-hashes.json'), mapOf(baseEn, baseJa))
    writeJson(join(localesDir, 'en.json'), { ...baseEn, nav: { ...baseEn.nav, about: 'Bio' } })
    commitAll(dir, 'reword about; map still records the old source')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['nav.about'])
  })

  it('a stale map entry does not hide a hand translation committed with its English', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.source-hashes.json'), mapOf(baseEn, baseJa))
    commitAll(dir, 'record sources')
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, hero: { title: '新しいタイトル' } })
    commitAll(dir, 'feature PR: reword + hand translation, no --mark-current')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual([])
  })

  it('a current map entry vouches for a key that history cannot (shallow or squashed history)', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    commitAll(dir, 'reword; ja untouched in history')
    writeJson(
      join(localesDir, 'ja.source-hashes.json'),
      mapOf(baseEn, baseJa, { 'hero.title': mod.sha('New Title') })
    )
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual([])
  })

  it('derives per-key sources from history: a later ja commit for one key does not bless another', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), {
      nav: { ...baseEn.nav, home: 'Start' },
      hero: { title: 'Newer Title' }
    })
    commitAll(dir, 'reword two English keys')
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, nav: { ...baseJa.nav, home: 'スタート' } })
    commitAll(dir, 'retranslate only nav.home')

    const derived = mod.deriveSourceHashes({ target: 'ja', rootDir: dir, localesDir })
    expect(derived.nav.home).toBe(mod.sha('Start'))
    expect(derived.hero.title).toBe(mod.sha('Original Title'))
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['hero.title'])
  })

  it('a key the committed map lacks falls back to git history (a hand-translated new key)', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.source-hashes.json'), mapOf(baseEn, baseJa))
    commitAll(dir, 'record sources')
    writeJson(join(localesDir, 'en.json'), { ...baseEn, card: 'Card' })
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, card: 'カード' })
    commitAll(dir, 'feature PR: new key, hand-translated in the same commit')
    writeJson(join(localesDir, 'en.json'), { ...baseEn, card: 'Card', extra: 'Extra' })
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, card: 'カード', extra: '追加' })

    const { result } = await run(dir, localesDir, { dryRun: true })
    // card: history says it came from today's English. extra: uncommitted, unknown source.
    expect(result.translatedPaths).toEqual(['extra'])
  })

  it('history skips a commit whose locale is invalid JSON instead of crediting every key to the next commit', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'Newer Title' } })
    writeFileSync(join(localesDir, 'ja.json'), JSON.stringify(baseJa, null, 2).replace(/}$/, ',}'))
    commitAll(dir, 'reword en; ja.json broken by a trailing comma')
    writeJson(join(localesDir, 'ja.json'), baseJa)
    commitAll(dir, 'fix the comma only')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['hero.title'])
  })

  it('an uncommitted edit to ja.json has no known source and is retranslated', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, nav: { ...baseJa.nav, about: '手で' } })
    const derived = mod.deriveSourceHashes({ target: 'ja', rootDir: dir, localesDir })
    expect(derived.nav.about).toBeNull()
    expect(derived.nav.home).toBe(mod.sha('Home'))
  })

  // Fall back per key, so a draft's good translation of a changed key survives.
  it('keeps a current draft translation of a changed key while the rest comes from ja.json', async () => {
    const { dir, localesDir } = makeTempRepo()
    const editedEn = { ...baseEn, hero: { title: 'New Title' } }
    writeJson(join(localesDir, 'en.json'), editedEn)
    // The draft has the new title right, but its nav.home is an older machine value.
    writeJson(join(localesDir, 'ja.draft.json'), {
      nav: { home: '古いホーム' },
      hero: { title: '新しいタイトル' }
    })
    writeJson(join(localesDir, 'ja.hashes.json'), {
      nav: { home: mod.sha('Old Home') },
      hero: { title: mod.sha('New Title') }
    })

    const { translated, result } = await run(dir, localesDir)
    expect(translated).toEqual([])
    expect(result.out).toEqual({ ...baseJa, hero: { title: '新しいタイトル' } })
  })

  it('ja.json wins over a draft value for the same current English (a later hand edit)', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.draft.json'), { ...baseJa, nav: { ...baseJa.nav, home: 'MT' } })
    writeJson(join(localesDir, 'ja.hashes.json'), mod.hashTree(baseEn))
    const { translated, result } = await run(dir, localesDir)
    expect(translated).toEqual([])
    expect(result.out).toEqual(baseJa)
  })

  it('reuses no draft value when the draft has no hash map', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    writeJson(join(localesDir, 'ja.draft.json'), { ...baseJa, hero: { title: '古い' } })
    const { translated } = await run(dir, localesDir)
    expect(translated).toEqual(['hero.title'])
  })

  // Every discarded draft is kept under its own name.
  it('backs up each discarded draft under a new name and never overwrites one', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.draft.json'), { nav: { home: '一回目' } })
    writeJson(join(localesDir, 'ja.hashes.json'), { nav: { home: mod.sha('Old') } })
    await run(dir, localesDir)
    expect(backups(localesDir)).toHaveLength(1)

    writeJson(join(localesDir, 'ja.draft.json'), { nav: { home: '二回目' } })
    writeJson(join(localesDir, 'ja.hashes.json'), { nav: { home: mod.sha('Old') } })
    await run(dir, localesDir)
    const names = backups(localesDir)
    expect(names).toHaveLength(2)
    const kept = names.map((n) => readJson(join(localesDir, n)).nav.home).sort()
    expect(kept).toEqual(['一回目', '二回目'].sort())
    for (const n of names) {
      expect(existsSync(join(localesDir, n.replace(/\.draft\.json$/, '.hashes.json')))).toBe(true)
    }
  })

  it('a backup skips a name whose hash backup already exists and touches neither file', async () => {
    const { localesDir } = makeTempRepo()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-05T10:00:00.000Z'))
    try {
      const draftPath = join(localesDir, 'ja.draft.json')
      const hashPath = join(localesDir, 'ja.hashes.json')
      writeJson(draftPath, { nav: { home: 'D' } })
      writeJson(hashPath, { nav: { home: 'h' } })
      const stray = join(localesDir, 'ja.backup-2026-12-05T10-00-00-000Z.hashes.json')
      writeFileSync(stray, 'stray')
      const path = await mod.backupDraft(draftPath, hashPath, localesDir, 'ja')
      expect(path).toBe(join(localesDir, 'ja.backup-2026-12-05T10-00-00-000Z-1.draft.json'))
      expect(readJson(path)).toEqual({ nav: { home: 'D' } })
      expect(existsSync(path.replace(/\.draft\.json$/, '.hashes.json'))).toBe(true)
      expect(readFileSync(stray, 'utf8')).toBe('stray')
      expect(existsSync(join(localesDir, 'ja.backup-2026-12-05T10-00-00-000Z.draft.json'))).toBe(
        false
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('writes no backup when no draft value is discarded, and none on a dry run', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.draft.json'), baseJa)
    writeJson(join(localesDir, 'ja.hashes.json'), mod.hashTree(baseEn))
    await run(dir, localesDir)
    expect(backups(localesDir)).toEqual([])

    writeJson(join(localesDir, 'ja.draft.json'), { nav: { home: '捨てる' } })
    writeJson(join(localesDir, 'ja.hashes.json'), { nav: { home: mod.sha('Old') } })
    await run(dir, localesDir, { dryRun: true })
    expect(backups(localesDir)).toEqual([])
  })

  it('a failed translation keeps English but records no hash, so the next run retries it', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    await run(dir, localesDir, { fail: ['hero.title'] })
    expect(readJson(join(localesDir, 'ja.draft.json')).hero.title).toBe('New Title')
    expect(readJson(join(localesDir, 'ja.hashes.json')).hero.title).toBeNull()

    const { translated } = await run(dir, localesDir)
    expect(translated).toEqual(['hero.title'])
  })

  it('--accept promotes the draft and records its sources in the committed map', async () => {
    const { dir, localesDir } = makeTempRepo()
    const editedEn = { ...baseEn, tags: ['One', 'Two'], hero: { title: 'New Title' } }
    writeJson(join(localesDir, 'en.json'), editedEn)
    await run(dir, localesDir)
    await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })

    expect(readJson(join(localesDir, 'ja.json')).hero.title).toBe('JA:New Title')
    expect(readJson(join(localesDir, 'ja.source-hashes.json')).source).toEqual(
      mod.hashTree(editedEn)
    )
    // Promoted files are Prettier-formatted, so a committed map passes `make lint`.
    const prettier = await import('prettier')
    for (const name of ['ja.json', 'ja.source-hashes.json']) {
      const path = join(localesDir, name)
      const options = (await prettier.resolveConfig(join(process.cwd(), name))) || {}
      expect(await prettier.check(readFileSync(path, 'utf8'), { ...options, filepath: path })).toBe(
        true
      )
    }
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual([])
  })

  it('--accept refuses es (hand-authored) and a draft with no hash map', async () => {
    const { dir, localesDir } = makeTempRepo()
    const opts = { rootDir: dir, localesDir }
    await expect(mod.acceptDraft({ target: 'es', ...opts })).rejects.toThrow(/hand-authored/)
    writeJson(join(localesDir, 'ja.draft.json'), baseJa)
    await expect(mod.acceptDraft({ target: 'ja', ...opts })).rejects.toThrow(/hashes/)
    writeJson(join(localesDir, 'ja.hashes.json'), mod.hashTree(baseEn))
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, hero: { title: '未コミット' } })
    await expect(mod.acceptDraft({ target: 'ja', ...opts })).rejects.toThrow(/Commit or stash/)
    expect(readJson(join(localesDir, 'ja.json')).hero.title).toBe('未コミット')
  })

  it('--accept keeps committed work made after the draft (hand fix, new key)', async () => {
    const { dir, localesDir } = makeTempRepo()
    const en2 = { ...baseEn, hero: { title: 'New Title' } }
    writeJson(join(localesDir, 'en.json'), en2)
    commitAll(dir, 'reword the hero title')
    await run(dir, localesDir) // draft: hero.title -> JA:New Title
    // Meanwhile on main: a hand fix to nav.home and a new hand-translated key.
    const en3 = { ...en2, card: 'Card' }
    writeJson(join(localesDir, 'en.json'), en3)
    writeJson(join(localesDir, 'ja.json'), {
      ...baseJa,
      nav: { ...baseJa.nav, home: 'ホーム（修正）' },
      card: 'カード'
    })
    commitAll(dir, 'hand fix + new key')

    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    const ja = readJson(join(localesDir, 'ja.json'))
    expect(ja.nav.home).toBe('ホーム（修正）')
    expect(ja.card).toBe('カード')
    expect(ja.hero.title).toBe('JA:New Title')
    expect(res.stale).toEqual([])
    expect(readJson(join(localesDir, 'ja.source-hashes.json')).source).toEqual(mod.hashTree(en3))
  })

  it("--accept takes a reviewer's draft edits, including a fix to a failed key", async () => {
    const { dir, localesDir } = makeTempRepo()
    const en2 = { ...baseEn, hero: { title: 'New Title' } }
    writeJson(join(localesDir, 'en.json'), en2)
    commitAll(dir, 'reword')
    await run(dir, localesDir, { fail: ['hero.title'] })
    const draft = readJson(join(localesDir, 'ja.draft.json'))
    draft.nav.home = 'ホーム（改善）' // English unchanged, reviewer improves the wording
    draft.hero.title = '新しいタイトル' // reviewer translates the failed key
    writeJson(join(localesDir, 'ja.draft.json'), draft)

    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    const ja = readJson(join(localesDir, 'ja.json'))
    expect(ja.nav.home).toBe('ホーム（改善）')
    expect(ja.hero.title).toBe('新しいタイトル')
    expect(res.stale).toEqual([])
    expect(readJson(join(localesDir, 'ja.source-hashes.json')).source).toEqual(mod.hashTree(en2))
  })

  it('--accept refuses a key changed in both ja.json and the draft, writing nothing', async () => {
    const { dir, localesDir } = makeTempRepo()
    await run(dir, localesDir)
    const draft = readJson(join(localesDir, 'ja.draft.json'))
    draft.nav.home = 'ドラフト側'
    writeJson(join(localesDir, 'ja.draft.json'), draft)
    writeJson(join(localesDir, 'ja.json'), {
      ...baseJa,
      nav: { ...baseJa.nav, home: 'コミット側' }
    })
    commitAll(dir, 'hand fix on main')

    await expect(mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })).rejects.toThrow(
      /both changed these keys.*nav\.home/
    )
    expect(readJson(join(localesDir, 'ja.json')).nav.home).toBe('コミット側')
    expect(existsSync(join(localesDir, 'ja.source-hashes.json'))).toBe(false)
  })

  it('--accept refuses a draft written before merge bases existed', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.draft.json'), baseJa)
    writeJson(join(localesDir, 'ja.hashes.json'), mod.hashTree(baseEn))
    await expect(mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })).rejects.toThrow(
      /base\.draft\.json/
    )
  })

  it('--accept keeps a stale committed value over a failed draft key, still flagged', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    commitAll(dir, 'reword')
    await run(dir, localesDir, { fail: ['hero.title'] })
    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    expect(readJson(join(localesDir, 'ja.json')).hero.title).toBe('元のタイトル')
    expect(res.stale).toEqual(['hero.title'])
    expect(readJson(join(localesDir, 'ja.source-hashes.json')).source.hero.title).toBe(
      mod.sha('Original Title')
    )
  })

  // Committing --accept output must not let history vouch for a key the map flags.
  it('a failed key --accept wrote as English is retranslated after the commit', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, card: 'Card' })
    commitAll(dir, 'new key')
    await run(dir, localesDir, { fail: ['card'] })
    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    expect(res.stale).toEqual(['card'])
    commitAll(dir, 'accept the draft')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['card'])
  })

  it('a stale draft value --accept wrote is retranslated after the commit', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, card: 'X1' })
    commitAll(dir, 'new key X1')
    await run(dir, localesDir) // draft: card -> JA:X1
    writeJson(join(localesDir, 'en.json'), { ...baseEn, card: 'X2' })
    commitAll(dir, 'reword to X2 before the draft is accepted')
    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    expect(readJson(join(localesDir, 'ja.json')).card).toBe('JA:X1')
    expect(res.stale).toEqual(['card'])
    commitAll(dir, 'accept the draft')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['card'])
  })

  // The map vouches for a value, not just an English text.
  it('a draft edit --accept flagged stale stays stale after the commit, even with an unchanged map', async () => {
    const { dir, localesDir } = makeTempRepo()
    const en1 = { ...baseEn, hero: { title: 'Old Title' } }
    writeJson(join(localesDir, 'en.json'), en1)
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, hero: { title: '古いタイトル' } })
    writeJson(
      join(localesDir, 'ja.source-hashes.json'),
      mapOf(en1, { ...baseJa, hero: { title: '古いタイトル' } })
    )
    commitAll(dir, 'translated, map current')
    await run(dir, localesDir) // every key reused
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    commitAll(dir, 'reword upstream')
    const draft = readJson(join(localesDir, 'ja.draft.json'))
    draft.hero.title = '古いタイトル（改）' // reviewer polishes the Old Title translation
    writeJson(join(localesDir, 'ja.draft.json'), draft)
    const res = await mod.acceptDraft({ target: 'ja', rootDir: dir, localesDir })
    expect(res.stale).toEqual(['hero.title'])
    commitAll(dir, 'accept the draft')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['hero.title'])
  })

  it('a hand translation counts even when the same commit marks another key current', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.source-hashes.json'), mapOf(baseEn, baseJa))
    commitAll(dir, 'record sources')
    const en2 = { ...baseEn, nav: { ...baseEn.nav, home: 'Start' }, hero: { title: 'New Title' } }
    writeJson(join(localesDir, 'en.json'), en2)
    writeJson(join(localesDir, 'ja.json'), {
      ...baseJa,
      nav: { ...baseJa.nav, home: 'スタート' },
      hero: { title: '新しいタイトル' }
    })
    await mod.markCurrent({ target: 'ja', keys: ['nav.home'], localesDir })
    commitAll(dir, 'hand-translate both, mark only nav.home')

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual([])
  })

  it('--mark-current records hand translations of changed keys and nothing else', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'ja.source-hashes.json'), mapOf(baseEn, baseJa))
    writeJson(join(localesDir, 'en.json'), {
      nav: { ...baseEn.nav, home: 'Start', about: 'Bio' },
      hero: baseEn.hero
    })
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, nav: { ...baseJa.nav, home: 'スタート' } })
    await mod.markCurrent({ target: 'ja', keys: ['nav.home'], localesDir })

    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['nav.about'])
    await expect(mod.markCurrent({ target: 'ja', keys: ['nav.nope'], localesDir })).rejects.toThrow(
      /nav\.nope/
    )
  })

  it('--mark-current with no map records only the marked key; history keeps the rest', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, hero: { title: 'New Title' } })
    writeJson(join(localesDir, 'ja.json'), { ...baseJa, hero: { title: '新しいタイトル' } })
    await mod.markCurrent({ target: 'ja', keys: ['hero.title'], localesDir })
    const map = readJson(join(localesDir, 'ja.source-hashes.json'))
    expect(map.source).toEqual({
      ...mod.hashTree(baseEn),
      nav: { home: null, about: null, projects: null },
      hero: { title: mod.sha('New Title') }
    })
    expect(map.value.hero.title).toBe(mod.sha('新しいタイトル'))
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual([])
    await expect(mod.markCurrent({ target: 'ja', keys: ['nav'], localesDir })).rejects.toThrow(
      /Not a string key/
    )
  })

  it('parses the CLI strictly: unknown flags and dry-run with a write mode are errors', () => {
    expect(mod.parseArgs(['--target', 'ja', '--dry-run'])).toMatchObject({
      target: 'ja',
      mode: 'translate',
      dryRun: true
    })
    expect(mod.parseArgs(['--target', 'ja', '--mark-current', 'a.b,c'])).toMatchObject({
      mode: 'mark-current',
      keys: ['a.b', 'c']
    })
    expect(() => mod.parseArgs(['--target', 'ja', '--dryrun'])).toThrow(/Unknown argument/)
    expect(() => mod.parseArgs(['--target', 'ja', '--accept', '--dry-run'])).toThrow(
      /does not take/
    )
    expect(() =>
      mod.parseArgs(['--target', 'ja', '--accept', '--bootstrap-source-hashes'])
    ).toThrow(/Choose one/)
    expect(() => mod.parseArgs(['--target', 'ja', '--mark-current'])).toThrow(/key list/)
    expect(() => mod.parseArgs(['--target', 'xx'])).toThrow(/Unknown target/)
    expect(() => mod.parseArgs(['--dry-run'])).toThrow(/Usage/)
  })

  it('--fresh retranslates every key', async () => {
    const { dir, localesDir } = makeTempRepo()
    const { result } = await run(dir, localesDir, { dryRun: true, fresh: true })
    expect(result.translatedPaths).toHaveLength(4)
  })

  it('handles arrays per element', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { tags: ['One', 'Two'] })
    writeJson(join(localesDir, 'ja.json'), { tags: ['一', '二'] })
    commitAll(dir, 'arrays')
    writeJson(join(localesDir, 'en.json'), { tags: ['One', 'Three', 'Four'] })
    const { result } = await run(dir, localesDir, { dryRun: true })
    expect(result.translatedPaths).toEqual(['tags[1]', 'tags[2]'])
    expect(result.out.tags[0]).toBe('一')
  })
})
