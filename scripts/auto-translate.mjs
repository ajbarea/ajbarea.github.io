#!/usr/bin/env node
// Translate i18n/locales/en.json into a target locale via local Ollama + Qwen2.5.
// Usage:
//   node scripts/auto-translate.mjs --target {es|ja|zh}            # incremental draft
//   node scripts/auto-translate.mjs --target {es|ja|zh} --dry-run  # list keys, write nothing
//   node scripts/auto-translate.mjs --target ja --fresh            # retranslate everything
//   node scripts/auto-translate.mjs --target ja --accept           # promote the reviewed draft
//   node scripts/auto-translate.mjs --target ja --mark-current hero.title,nav.home  # hand-translated
//   node scripts/auto-translate.mjs --target ja --bootstrap-source-hashes
//
// Files in i18n/locales/:
//   {target}.json                committed translation
//   {target}.source-hashes.json  committed: per key, the hash of the English that the
//                                committed value was translated FROM (gettext's `#| msgid`)
//   {target}.draft.json          gitignored: the draft this script writes
//   {target}.hashes.json         gitignored: per key, the English each draft value came from
//   {target}.backup-*.draft.json gitignored: a draft kept before any of its values was dropped
//
// Each key is taken from the first source whose recorded English matches today's en.json:
// the committed {target}.json, then the draft, else it is translated. With no committed
// map, the sources are derived per key from git history (en.json at the commit that last
// changed that key's translation); an uncommitted edit has no known source.
// --accept copies the draft to {target}.json and its hash map to {target}.source-hashes.json.

import { execFileSync } from 'node:child_process'
import { constants as fsConstants, existsSync, readFileSync } from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES = resolve(ROOT, 'i18n/locales')

const LANG_NAMES = {
  es: 'Spanish (Latin-American neutral, informal tú, masculine)',
  ja: 'Japanese (polite desu-masu form for UI strings)',
  zh: 'Simplified Chinese (Mainland conventions, neutral register)'
}

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434'
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:7b-instruct'

function systemPrompt(targetLang) {
  return `You are a UI string translator for a software portfolio website. Translate English to ${LANG_NAMES[targetLang]}.

STRICT OUTPUT RULES:
1. Reply with ONLY the translated string. No commentary, no quotes wrapping your answer, no preamble like "The translation is:".
2. Preserve all placeholders like {name}, {title}, {category}, {mode} EXACTLY. Never translate the words inside braces.
3. Preserve the special vue-i18n escape {'@'} EXACTLY (it renders as a literal @ symbol).
4. Preserve proper nouns: AJ Barea, RIT, IEEE, NC State, HackerRank, Claude, InteFL, PyTorch, Federated Learning, Kourai Khryseai, BioRadio, MCP, SQLite, OpenTelemetry, Jaeger, Prometheus, etc.
5. Preserve initialisms (MS, PhD, GPA, RDC, SOP, SQL, CI, FL, AI, ML, NLP, RL, DQN, MIDI, EMG, EEG, GUI, CLI, REPL, VN, TTS) unless the target language has an established native form.
6. If the source is a single word or short label, the output must be a single word or short label of equivalent register (button text stays button text).
7. Punctuation and capitalization: follow the target language's conventions, not English's.`
}

async function callOllama(source, targetLang) {
  const res = await fetch(`${OLLAMA_HOST}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      system: systemPrompt(targetLang),
      prompt: source,
      stream: false,
      options: { temperature: 0.1, top_p: 0.9, num_predict: 4000 }
    })
  })
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`)
  const data = await res.json()
  return data.response
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim()
}

const PLACEHOLDER_RE = /\{[^{}]*\}/g

function placeholders(s) {
  return new Set((s.match(PLACEHOLDER_RE) || []).map((p) => p))
}

function validate(source, target) {
  const src = placeholders(source)
  const tgt = placeholders(target)
  if (src.size !== tgt.size) return `placeholder count: ${src.size} vs ${tgt.size}`
  for (const p of src) if (!tgt.has(p)) return `missing placeholder ${p}`
  // Heuristic: if Qwen echoed the source string back inside a longer commentary
  // ("The translation of 'X' is 'Y'."), reject. Skip for very short sources where
  // the target may legitimately contain the source word (e.g. proper nouns).
  if (source.length >= 8 && target.includes(source) && target.length > source.length * 1.5) {
    return `target contains source verbatim with extra wrapping`
  }
  return null
}

// 16-hex SHA-256 over the source string (mirrors velocity-fl's config_fingerprint width).
function sha(s) {
  return createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16)
}

// Mirror the source structure, replacing each leaf string with the hash of its source.
// Written to {target}.hashes.json so the next run can tell which English strings changed.
function hashTree(source) {
  if (Array.isArray(source)) return source.map(hashTree)
  if (source !== null && typeof source === 'object') {
    const out = {}
    for (const key of Object.keys(source)) out[key] = hashTree(source[key])
    return out
  }
  if (typeof source === 'string') return sha(source)
  return source
}

async function pingOllama() {
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/tags`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    const found = (data.models || []).find((m) => m.name === MODEL)
    if (!found) {
      throw new Error(`model ${MODEL} not pulled. Run: ollama pull ${MODEL}`)
    }
  } catch (err) {
    throw new Error(`Ollama not reachable at ${OLLAMA_HOST}: ${err.message}`, { cause: err })
  }
}

// Returns the translation, or null when every attempt failed (the caller keeps English).
async function translate(source, targetLang, path) {
  let lastResult = null
  let lastReason = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    let result
    try {
      result = await callOllama(source, targetLang)
    } catch (err) {
      console.warn(`  ${path} attempt ${attempt} HTTP error: ${err.message}`)
      lastReason = `HTTP error: ${err.message}`
      continue
    }
    const reason = validate(source, result)
    if (!reason) return result
    lastResult = result
    lastReason = reason
    console.warn(`  ${path} attempt ${attempt} rejected (${reason}); retrying`)
  }
  console.warn(`  ${path} failed: ${lastReason}`)
  if (lastResult) console.warn(`      qwen output: ${shortPreview(lastResult)}`)
  return null
}

function shortPreview(s) {
  const flat = s.replace(/\s+/g, ' ').slice(0, 70)
  return flat.length < s.length ? `${flat}...` : flat
}

function child(tree, key) {
  return tree !== null && typeof tree === 'object' ? tree[key] : undefined
}

// Visit every string leaf with the path format the run reports (`a.b`, `list[0]`).
// Returns a copy of `tree` with each string leaf replaced by fn(path, leaf).
function mapLeaves(tree, fn, path = '') {
  if (Array.isArray(tree)) return tree.map((v, i) => mapLeaves(v, fn, `${path}[${i}]`))
  if (tree !== null && typeof tree === 'object') {
    const out = {}
    for (const key of Object.keys(tree)) {
      out[key] = mapLeaves(tree[key], fn, path ? `${path}.${key}` : key)
    }
    return out
  }
  return typeof tree === 'string' ? fn(path, tree) : tree
}

function flatten(tree) {
  const flat = new Map()
  mapLeaves(tree, (p, v) => flat.set(p, v))
  return flat
}

// Walk en.json. Each leaf takes the first candidate ({ value, hashes }) whose recorded
// source hash equals the hash of today's English; otherwise it is translated.
// Returns [value, hash]: hash is null for a key whose translation failed.
async function walk(source, candidates, path, ctx) {
  if (Array.isArray(source) || (source !== null && typeof source === 'object')) {
    const isArray = Array.isArray(source)
    const value = isArray ? [] : {}
    const hash = isArray ? [] : {}
    for (const key of Object.keys(source)) {
      const k = isArray ? Number(key) : key
      const childPath = isArray ? `${path}[${k}]` : path ? `${path}.${k}` : k
      const next = candidates.map((c) => ({ value: child(c.value, k), hashes: child(c.hashes, k) }))
      ;[value[k], hash[k]] = await walk(source[k], next, childPath, ctx)
    }
    return [value, hash]
  }
  if (typeof source !== 'string') return [source, source]

  const h = sha(source)
  for (const c of candidates) {
    if (typeof c.value === 'string' && c.hashes === h) {
      ctx.reused++
      return [c.value, h]
    }
  }
  ctx.translatedPaths.push(path)
  if (ctx.dryRun) {
    console.log(`  [dry-run] would translate ${path}`)
    return [source, h]
  }
  const result = await ctx.translateFn(source, ctx.target, path)
  if (result == null) {
    ctx.failedPaths.push(path)
    return [source, null]
  }
  console.log(`  ${path} → ${shortPreview(result)}`)
  return [result, h]
}

// Draft string leaves the new output does not keep (each one is lost unless backed up).
function countDiscarded(draft, out) {
  if (typeof draft === 'string') return out === draft ? 0 : 1
  if (draft === null || typeof draft !== 'object') return 0
  let n = 0
  for (const key of Object.keys(draft)) n += countDiscarded(draft[key], child(out, key))
  return n
}

function git(rootDir, args, input) {
  return execFileSync('git', ['-C', rootDir, ...args], {
    input,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe']
  })
}

// Read many `<rev>:<path>` blobs through one `git cat-file --batch` process.
// Returns one parsed JSON value (or null when missing/unparseable) per spec.
function readBlobs(rootDir, specs) {
  if (specs.length === 0) return []
  const buf = git(rootDir, ['cat-file', '--batch'], specs.join('\n') + '\n')
  const out = []
  let pos = 0
  for (let i = 0; i < specs.length; i++) {
    const nl = buf.indexOf(10, pos)
    const header = buf.toString('utf8', pos, nl).split(' ')
    pos = nl + 1
    if (header[1] !== 'blob') {
      out.push(null)
      continue
    }
    const size = Number(header[2])
    try {
      out.push(JSON.parse(buf.toString('utf8', pos, pos + size)))
    } catch {
      out.push(null)
    }
    pos += size + 1
  }
  return out
}

// Per key, the hash of the English that the current {target}.json value was translated
// from: en.json at the commit that last changed that key's translation. A value that
// differs from the last committed one (an uncommitted edit) gets null. Returns null when
// git history is unavailable.
function deriveSourceHashes({ target, rootDir = ROOT, localesDir = LOCALES }) {
  const committedPath = resolve(localesDir, `${target}.json`)
  if (!existsSync(committedPath)) return null
  const toGit = (p) => relative(rootDir, p).split(sep).join('/')
  const relTarget = toGit(committedPath)
  const relEn = toGit(resolve(localesDir, 'en.json'))
  let commits
  try {
    commits = git(rootDir, ['log', '--format=%H', '--reverse', '--', relTarget])
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
    if (git(rootDir, ['rev-parse', '--is-shallow-repository']).toString().trim() === 'true') {
      console.warn('Warning: shallow clone; git history may not reach the original translations')
    }
  } catch {
    return null
  }
  const blobs = readBlobs(
    rootDir,
    commits.flatMap((c) => [`${c}:${relTarget}`, `${c}:${relEn}`])
  )
  const sources = new Map()
  let prev = new Map()
  for (let i = 0; i < commits.length; i++) {
    const flatTarget = flatten(blobs[2 * i])
    const flatEn = flatten(blobs[2 * i + 1])
    for (const [p, v] of flatTarget) {
      if (prev.get(p) === v) continue
      const en = flatEn.get(p)
      sources.set(p, typeof en === 'string' ? sha(en) : null)
    }
    prev = flatTarget
  }
  const current = JSON.parse(readFileSync(committedPath, 'utf8'))
  return mapLeaves(current, (p, v) => (prev.get(p) === v ? (sources.get(p) ?? null) : null))
}

async function readJsonIfExists(path) {
  return existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : null
}

// Written through the repo's Prettier config, so a committed file passes `make lint`.
async function writeJson(path, value) {
  let text = JSON.stringify(value, null, 2) + '\n'
  try {
    const prettier = await import('prettier')
    const options = (await prettier.resolveConfig(path)) || {}
    text = await prettier.format(text, { ...options, filepath: path })
  } catch (err) {
    console.warn(`Warning: Prettier unavailable (${err.message}); wrote plain JSON`)
  }
  await writeFile(path, text, 'utf8')
}

// Copy the draft to a new timestamped name; never overwrite an earlier backup.
async function backupDraft(draftPath, localesDir, target) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (let n = 0; ; n++) {
    const name = `${target}.backup-${stamp}${n ? `-${n}` : ''}.draft.json`
    const backupPath = resolve(localesDir, name)
    try {
      await copyFile(draftPath, backupPath, fsConstants.COPYFILE_EXCL)
      return backupPath
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }
  }
}

function checkTarget(target) {
  if (!LANG_NAMES[target]) {
    throw new Error(
      `Unknown target: ${target}. Choose one of ${Object.keys(LANG_NAMES).join(', ')}`
    )
  }
}

async function runAutoTranslate({
  target,
  fresh = false,
  dryRun = false,
  rootDir = ROOT,
  localesDir = LOCALES,
  translateFn = null
}) {
  checkTarget(target)
  if (!dryRun && !translateFn) await pingOllama()

  const source = JSON.parse(await readFile(resolve(localesDir, 'en.json'), 'utf8'))
  const draftPath = resolve(localesDir, `${target}.draft.json`)
  const hashPath = resolve(localesDir, `${target}.hashes.json`)
  const committedPath = resolve(localesDir, `${target}.json`)
  const sourceHashPath = resolve(localesDir, `${target}.source-hashes.json`)

  const draft = await readJsonIfExists(draftPath)
  const candidates = []
  if (fresh) {
    console.log(`--fresh: retranslating every key`)
  } else {
    const committed = await readJsonIfExists(committedPath)
    if (committed) {
      let reference = await readJsonIfExists(sourceHashPath)
      if (reference) {
        console.log(`Reusing ${target}.json where ${target}.source-hashes.json matches en.json`)
      } else {
        reference = deriveSourceHashes({ target, rootDir, localesDir })
        if (reference) {
          console.log(`No ${target}.source-hashes.json; derived each key's source from git history`)
        } else {
          console.warn(`Warning: no source record for ${target}.json; not reusing it`)
        }
      }
      if (reference) candidates.push({ value: committed, hashes: reference })
    }
    if (draft) {
      const draftHashes = await readJsonIfExists(hashPath)
      if (draftHashes) candidates.push({ value: draft, hashes: draftHashes })
      else
        console.warn(`Warning: ${target}.draft.json has no ${target}.hashes.json; not reusing it`)
    }
  }

  console.log(
    `${dryRun ? '[dry-run] Checking' : 'Translating'} en → ${LANG_NAMES[target]} via ${MODEL}\n`
  )
  const ctx = {
    target,
    dryRun,
    translateFn: translateFn || translate,
    translatedPaths: [],
    failedPaths: [],
    reused: 0
  }
  const start = Date.now()
  const [out, outHashes] = await walk(source, candidates, '', ctx)
  const result = {
    translatedPaths: ctx.translatedPaths,
    failedPaths: ctx.failedPaths,
    reusedCount: ctx.reused,
    out,
    backupPath: null
  }

  if (dryRun) {
    console.log(
      `\nDry run: ${ctx.translatedPaths.length} key(s) would be translated, ${ctx.reused} reused.`
    )
    return result
  }

  const discarded = draft ? countDiscarded(draft, out) : 0
  if (discarded > 0) {
    result.backupPath = await backupDraft(draftPath, localesDir, target)
    console.log(`Kept the previous draft (${discarded} value(s) replaced) as ${result.backupPath}`)
  }
  await writeJson(draftPath, out)
  await writeJson(hashPath, outHashes)
  console.log(`\nWrote ${draftPath}`)
  console.log(`Wrote ${hashPath}`)
  console.log(
    `Translated ${ctx.translatedPaths.length}, reused ${ctx.reused} in ${((Date.now() - start) / 1000).toFixed(1)}s`
  )
  if (ctx.failedPaths.length > 0) {
    console.log(`\n${ctx.failedPaths.length} key(s) kept English and will be retried next run:`)
    for (const p of ctx.failedPaths) console.log(`  - ${p}`)
  }
  console.log(`\nReview: diff ${committedPath} ${draftPath}`)
  console.log(`Then promote: node scripts/auto-translate.mjs --target ${target} --accept`)
  return result
}

// Promote the reviewed draft: {target}.json <- draft, {target}.source-hashes.json <- its hashes.
async function acceptDraft({ target, localesDir = LOCALES }) {
  checkTarget(target)
  if (target === 'es') {
    throw new Error('es.json is hand-authored; never promote a machine draft over it')
  }
  const draft = await readJsonIfExists(resolve(localesDir, `${target}.draft.json`))
  if (!draft) throw new Error(`No ${target}.draft.json to accept`)
  const hashes = await readJsonIfExists(resolve(localesDir, `${target}.hashes.json`))
  if (!hashes) throw new Error(`${target}.draft.json has no ${target}.hashes.json; rerun the draft`)
  await writeJson(resolve(localesDir, `${target}.json`), draft)
  await writeJson(resolve(localesDir, `${target}.source-hashes.json`), hashes)
  const unknown = []
  mapLeaves(hashes, (p, v) => v === null && unknown.push(p))
  console.log(`Promoted ${target}.draft.json to ${target}.json and recorded its sources`)
  if (unknown.length) console.log(`Still English, retried next run: ${unknown.join(', ')}`)
}

// Record that the committed translation of each key in `keys` was made from today's
// English (a hand translation). Other keys keep their recorded source.
async function markCurrent({ target, keys, localesDir = LOCALES }) {
  checkTarget(target)
  const source = JSON.parse(await readFile(resolve(localesDir, 'en.json'), 'utf8'))
  const committed = flatten(await readJsonIfExists(resolve(localesDir, `${target}.json`)))
  const mapPath = resolve(localesDir, `${target}.source-hashes.json`)
  const recorded = flatten(await readJsonIfExists(mapPath))
  const wanted = new Set(keys)
  const updated = mapLeaves(source, (p, v) => {
    if (!wanted.has(p)) return recorded.get(p) ?? null
    if (typeof committed.get(p) !== 'string') throw new Error(`${target}.json has no ${p}`)
    wanted.delete(p)
    return sha(v)
  })
  if (wanted.size > 0) throw new Error(`Not in en.json: ${[...wanted].join(', ')}`)
  await writeJson(mapPath, updated)
  console.log(`Recorded ${keys.length} key(s) of ${target}.json as translated from today's en.json`)
}

async function main() {
  const args = process.argv.slice(2)
  const targetIdx = args.indexOf('--target')
  if (targetIdx === -1 || !args[targetIdx + 1]) {
    console.error(
      'Usage: node scripts/auto-translate.mjs --target {es|ja|zh} [--fresh] [--dry-run] [--accept] [--mark-current k1,k2] [--bootstrap-source-hashes]'
    )
    process.exit(1)
  }
  const target = args[targetIdx + 1]
  checkTarget(target)
  if (args.includes('--accept')) return acceptDraft({ target })
  const markIdx = args.indexOf('--mark-current')
  if (markIdx !== -1) {
    const keys = (args[markIdx + 1] || '').split(',').filter(Boolean)
    if (keys.length === 0) throw new Error('--mark-current needs a comma-separated key list')
    return markCurrent({ target, keys })
  }
  if (args.includes('--bootstrap-source-hashes')) {
    const derived = deriveSourceHashes({ target })
    if (!derived) throw new Error(`No git history for ${target}.json`)
    const path = resolve(LOCALES, `${target}.source-hashes.json`)
    await writeJson(path, derived)
    console.log(`Wrote ${path}`)
    return
  }
  await runAutoTranslate({
    target,
    fresh: args.includes('--fresh'),
    dryRun: args.includes('--dry-run')
  })
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  main().catch((err) => {
    console.error(`\n${err.stack || err.message}`)
    process.exit(1)
  })
}

export {
  sha,
  hashTree,
  walk,
  validate,
  placeholders,
  mapLeaves,
  deriveSourceHashes,
  runAutoTranslate,
  acceptDraft,
  markCurrent
}
