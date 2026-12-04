import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempDirs: string[] = []

function makeTempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'auto-translate-test-'))
  tempDirs.push(dir)
  const localesDir = join(dir, 'i18n', 'locales')
  mkdirSync(localesDir, { recursive: true })

  execFileSync('git', ['init', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir })

  const baseEn = {
    nav: { home: 'Home', about: 'About', projects: 'Projects' },
    hero: { title: 'Original Title' }
  }
  const baseJa = {
    nav: { home: 'ホーム', about: '概要', projects: 'プロジェクト' },
    hero: { title: '元のタイトル' }
  }

  writeFileSync(join(localesDir, 'en.json'), JSON.stringify(baseEn, null, 2) + '\n')
  writeFileSync(join(localesDir, 'ja.json'), JSON.stringify(baseJa, null, 2) + '\n')
  execFileSync('git', ['add', '.'], { cwd: dir })
  execFileSync('git', ['commit', '-m', 'base'], { cwd: dir })
  // Point origin/main at the committed base so origin/main:i18n/locales/en.json resolves.
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: dir })

  return { dir, localesDir, baseEn, baseJa }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('auto-translate stale draft seeding (#151)', () => {
  it('with a stale draft on disk, seeds from committed locale + origin/main and translates only the changed key', async () => {
    const { dir, localesDir, baseEn } = makeTempRepo()

    // Edit one key in working-tree en.json.
    const editedEn = {
      ...baseEn,
      hero: { title: 'Updated Title' }
    }
    writeFileSync(join(localesDir, 'en.json'), JSON.stringify(editedEn, null, 2) + '\n')

    // Put a stale draft + stale hashes on disk (missing nav.about, nav.projects, hero.title).
    writeFileSync(
      join(localesDir, 'ja.draft.json'),
      JSON.stringify({ nav: { home: '古いホーム' } }, null, 2) + '\n'
    )
    writeFileSync(
      join(localesDir, 'ja.hashes.json'),
      JSON.stringify({ nav: { home: '0000000000000000' } }, null, 2) + '\n'
    )

    const mod = await import('../../../scripts/auto-translate.mjs')
    expect(typeof mod.runAutoTranslate).toBe('function')

    const translated: string[] = []
    await mod.runAutoTranslate({
      target: 'ja',
      rootDir: dir,
      localesDir,
      translateFn: async (source: string, _lang: string, path: string) => {
        translated.push(path)
        return `JA:${source}`
      }
    })

    expect(translated).toEqual(['hero.title'])

    const writtenDraft = JSON.parse(readFileSync(join(localesDir, 'ja.draft.json'), 'utf8'))
    expect(writtenDraft.nav).toEqual({
      home: 'ホーム',
      about: '概要',
      projects: 'プロジェクト'
    })
    expect(writtenDraft.hero.title).toBe('JA:Updated Title')
    const backup = JSON.parse(readFileSync(join(localesDir, 'ja.stale.draft.json'), 'utf8'))
    expect(backup).toEqual({ nav: { home: '古いホーム' } })
  })

  async function run(localesDir: string, dir: string, dryRun = false) {
    const mod = await import('../../../scripts/auto-translate.mjs')
    const translated: string[] = []
    const result = await mod.runAutoTranslate({
      target: 'ja',
      rootDir: dir,
      localesDir,
      dryRun,
      translateFn: async (source: string, _lang: string, path: string) => {
        translated.push(path)
        return `JA:${source}`
      }
    })
    return { mod, translated, result }
  }

  function writeJson(path: string, value: unknown) {
    writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
  }

  it('refuses a current draft whose value disagrees with a later edit to the committed locale', async () => {
    const { dir, localesDir, baseEn, baseJa } = makeTempRepo()
    const { hashTree } = await import('../../../scripts/auto-translate.mjs')
    writeJson(join(localesDir, 'ja.draft.json'), { ...baseJa, nav: { ...baseJa.nav, home: 'MT' } })
    writeJson(join(localesDir, 'ja.hashes.json'), hashTree(baseEn))

    const { translated, result } = await run(localesDir, dir)

    expect(result.mode).toBe('seeded-stale-refused')
    expect(translated).toEqual([])
    expect(JSON.parse(readFileSync(join(localesDir, 'ja.draft.json'), 'utf8'))).toEqual(baseJa)
    expect(existsSync(join(localesDir, 'ja.stale.draft.json'))).toBe(true)
  })

  it('resumes a draft that already translated the edited English key', async () => {
    const { dir, localesDir, baseEn, baseJa } = makeTempRepo()
    const { hashTree } = await import('../../../scripts/auto-translate.mjs')
    const editedEn = { ...baseEn, hero: { title: 'Updated Title' } }
    writeJson(join(localesDir, 'en.json'), editedEn)
    writeJson(join(localesDir, 'ja.draft.json'), { ...baseJa, hero: { title: '新しいタイトル' } })
    writeJson(join(localesDir, 'ja.hashes.json'), hashTree(editedEn))

    const { translated, result } = await run(localesDir, dir)

    expect(result.mode).toBe('resumed')
    expect(translated).toEqual([])
    expect(result.out.hero.title).toBe('新しいタイトル')
    expect(existsSync(join(localesDir, 'ja.stale.draft.json'))).toBe(false)
  })

  it('refuses a draft whose array is shorter than the committed one', async () => {
    const { dir, localesDir } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { tags: ['One', 'Two'] })
    writeJson(join(localesDir, 'ja.json'), { tags: ['一', '二'] })
    execFileSync('git', ['commit', '-am', 'arrays'], { cwd: dir })
    execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: dir })
    const { hashTree } = await import('../../../scripts/auto-translate.mjs')
    writeJson(join(localesDir, 'ja.draft.json'), { tags: ['一'] })
    writeJson(join(localesDir, 'ja.hashes.json'), hashTree({ tags: ['One'] }))

    const { translated, result } = await run(localesDir, dir)

    expect(result.mode).toBe('seeded-stale-refused')
    expect(translated).toEqual([])
    expect(result.out).toEqual({ tags: ['一', '二'] })
  })

  it('seeds a missing draft and writes nothing on a dry run', async () => {
    const { dir, localesDir, baseEn } = makeTempRepo()
    writeJson(join(localesDir, 'en.json'), { ...baseEn, nav: { ...baseEn.nav, home: 'Start' } })

    const { result } = await run(localesDir, dir, true)

    expect(result.mode).toBe('seeded')
    expect(result.translatedPaths).toEqual(['nav.home'])
    expect(result.reusedCount).toBe(3)
    expect(existsSync(join(localesDir, 'ja.draft.json'))).toBe(false)
    expect(existsSync(join(localesDir, 'ja.hashes.json'))).toBe(false)
  })
})
