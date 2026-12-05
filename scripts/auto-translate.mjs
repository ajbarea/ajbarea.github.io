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
//   {target}.source-hashes.json  committed: { source, value }, per key the hash of the
//                                English the translation was made FROM (gettext's
//                                `#| msgid`) and of the translation that record vouches for
//   {target}.draft.json          gitignored: the draft this script writes
//   {target}.hashes.json         gitignored: per key, the English each draft value came from
//   {target}.base.draft.json     gitignored: the merge base --accept uses (committed value,
//                                drafted value and English per key when the draft was written)
//   {target}.backup-*.draft.json gitignored: a draft (and its .hashes.json) kept before any
//                                of its values was dropped
//
// Each key is taken from the first source whose recorded English matches today's en.json:
// the committed {target}.json, then the draft, else it is translated. The committed map
// speaks for a key only while {target}.json still holds the value it vouches for; otherwise
// (a hand translation, or no map) the source comes from git history (deriveSourceHashes),
// and an uncommitted edit has no known source.
// --accept merges the reviewed draft into {target}.json (3-way, see acceptDraft) and
// records each key's source in {target}.source-hashes.json.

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

// path -> leaf for every non-object leaf (null included), in mapLeaves' path format.
function flatten(tree, path = '', flat = new Map()) {
  if (Array.isArray(tree)) tree.forEach((v, i) => flatten(v, `${path}[${i}]`, flat))
  else if (tree !== null && typeof tree === 'object') {
    for (const key of Object.keys(tree)) flatten(tree[key], path ? `${path}.${key}` : key, flat)
  } else if (path) flat.set(path, tree)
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

// A path as git names it: relative to the repo root, with forward slashes.
function gitPath(rootDir, p) {
  return relative(rootDir, p).split(sep).join('/')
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

// Read a committed {target}.source-hashes.json tree: { source, value }, each shaped like
// en.json. Returns null for a missing or malformed map (an older format says nothing).
function readSourceMap(tree) {
  const isTree = (t) => t !== null && typeof t === 'object'
  if (!isTree(tree) || !isTree(tree.source) || !isTree(tree.value)) return null
  return { source: flatten(tree.source), value: flatten(tree.value) }
}

// The map to commit: per key of `shape`, the source hash `sourceOf(p)` and the hash of
// the translation `valueOf(p)` it vouches for.
function sourceMapTree(shape, sourceOf, valueOf) {
  return {
    source: mapLeaves(shape, (p) => sourceOf(p) ?? null),
    value: mapLeaves(shape, (p) => valueHash(valueOf(p)))
  }
}

// The recorded source of key `p` holding `value`, or undefined when the map does not
// vouch for that value (a later hand edit, a new key, no map).
function vouchedSource(map, p, value) {
  if (!map || typeof value !== 'string' || map.value.get(p) !== sha(value)) return undefined
  return map.source.get(p) ?? null
}

// Per key, the hash of the English that the current {target}.json value was translated
// from, judged at the commit that last changed that key's translation: the map's source
// when the map at that commit vouches for this very value (written by --accept or
// --mark-current, so a stale or failed key it flagged stays flagged), else en.json at
// that commit (a hand translation committed with its English). A value that differs from
// the last committed one (an uncommitted edit) gets null. Returns null when git history
// is unavailable.
function deriveSourceHashes({ target, rootDir = ROOT, localesDir = LOCALES }) {
  const committedPath = resolve(localesDir, `${target}.json`)
  if (!existsSync(committedPath)) return null
  const toGit = (p) => gitPath(rootDir, p)
  const relTarget = toGit(committedPath)
  const relEn = toGit(resolve(localesDir, 'en.json'))
  const relMap = toGit(resolve(localesDir, `${target}.source-hashes.json`))
  let commits
  try {
    commits = git(rootDir, ['log', '--format=%H', '--reverse', '--topo-order', '--', relTarget])
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
    if (git(rootDir, ['rev-parse', '--is-shallow-repository']).toString().trim() === 'true') {
      console.warn('Warning: shallow clone; git history may not reach the original translations')
    }
  } catch {
    console.warn(`Warning: no git history for ${relTarget}; its keys have no known source`)
    return null
  }
  const blobs = readBlobs(
    rootDir,
    commits.flatMap((c) => [`${c}:${relTarget}`, `${c}:${relEn}`, `${c}:${relMap}`])
  )
  const sources = new Map()
  let prev = new Map()
  for (let i = 0; i < commits.length; i++) {
    const [target, en, mapTree] = blobs.slice(3 * i, 3 * i + 3)
    // A commit where the locale is missing or invalid JSON says nothing about its keys.
    if (target === null) continue
    const flatTarget = flatten(target)
    const flatEn = flatten(en)
    const map = readSourceMap(mapTree)
    for (const [p, v] of flatTarget) {
      if (prev.get(p) === v) continue
      const vouched = vouchedSource(map, p, v)
      if (vouched !== undefined) {
        sources.set(p, vouched)
        continue
      }
      const e = flatEn.get(p)
      sources.set(p, typeof e === 'string' ? sha(e) : null)
    }
    prev = flatTarget
  }
  const current = JSON.parse(readFileSync(committedPath, 'utf8'))
  return mapLeaves(current, (p, v) => (prev.get(p) === v ? (sources.get(p) ?? null) : null))
}

// Per key of `committed`, the hash of the English it was translated from. A key counts
// as made from today's English when either record says so: the committed map (while it
// vouches for the committed value), or git history (see deriveSourceHashes), so a hand
// translation committed with its English counts even if nobody updated the map.
// Otherwise the map's source, else history's, else null (unknown, so the key is
// retranslated). History is read only when the map is not enough.
async function loadReference({ target, rootDir, localesDir, committed, source }) {
  const mapTree = await readJsonIfExists(resolve(localesDir, `${target}.source-hashes.json`))
  const map = readSourceMap(mapTree)
  if (mapTree && !map)
    console.warn(`Warning: ${target}.source-hashes.json is not { source, value }; ignored`)
  const english = flatten(source)
  let derived = null
  const reference = mapLeaves(committed, (p, v) => {
    const en = english.get(p)
    const h = typeof en === 'string' ? sha(en) : undefined
    const recorded = vouchedSource(map, p, v)
    if (h !== undefined && recorded === h) return h
    derived ??= flatten(deriveSourceHashes({ target, rootDir, localesDir }))
    if (h !== undefined && derived.get(p) === h) return h
    return recorded !== undefined ? recorded : (derived.get(p) ?? null)
  })
  if (!mapTree) {
    console.log(`No ${target}.source-hashes.json; derived each key's source from git history`)
  }
  return reference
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
// Its hash map goes beside it as {target}.backup-*.hashes.json, so a backup stays usable.
async function backupDraft(draftPath, hashPath, localesDir, target) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (let n = 0; ; n++) {
    const base = `${target}.backup-${stamp}${n ? `-${n}` : ''}`
    const backupPath = resolve(localesDir, `${base}.draft.json`)
    const hashBackupPath = resolve(localesDir, `${base}.hashes.json`)
    if (existsSync(hashBackupPath)) continue
    try {
      await copyFile(draftPath, backupPath, fsConstants.COPYFILE_EXCL)
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      continue
    }
    if (existsSync(hashPath)) await copyFile(hashPath, hashBackupPath, fsConstants.COPYFILE_EXCL)
    return backupPath
  }
}

function valueHash(v) {
  return typeof v === 'string' ? sha(v) : null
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

  const basePath = resolve(localesDir, `${target}.base.draft.json`)
  const draft = await readJsonIfExists(draftPath)
  const candidates = []
  if (fresh) {
    console.log(`--fresh: retranslating every key`)
  } else {
    const committed = await readJsonIfExists(committedPath)
    if (committed) {
      const reference = await loadReference({ target, rootDir, localesDir, committed, source })
      candidates.push({ value: committed, hashes: reference })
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
    result.backupPath = await backupDraft(draftPath, hashPath, localesDir, target)
    console.log(`Kept the previous draft (${discarded} value(s) replaced) as ${result.backupPath}`)
  }
  await writeJson(draftPath, out)
  await writeJson(hashPath, outHashes)
  // The merge base for --accept: each key's committed and drafted value as of now.
  const committedNow = flatten(await readJsonIfExists(committedPath))
  const english = flatten(source)
  const base = { committed: {}, written: {}, source: {} }
  for (const [p, v] of flatten(out)) {
    base.written[p] = valueHash(v)
    base.committed[p] = valueHash(committedNow.get(p))
    base.source[p] = valueHash(english.get(p))
  }
  await writeJson(basePath, base)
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

// Refuse while any of `paths` has uncommitted edits: a write mode replaces those files, and
// an uncommitted edit has no other copy.
function requireCommitted(rootDir, paths, what, mode) {
  let dirty
  try {
    dirty = git(rootDir, ['status', '--porcelain', '--', ...paths.map((q) => gitPath(rootDir, q))])
      .toString('utf8')
      .trim()
  } catch (err) {
    throw new Error(`Cannot check git status before ${mode}: ${err.message}`, { cause: err })
  }
  if (dirty) throw new Error(`Commit or stash the edits to ${what} first:\n${dirty}`)
}

// Promote the reviewed draft as a 3-way merge against {target}.base.draft.json (each
// key's committed value, drafted value and English when the draft was written):
//   - edited in the draft only (a reviewer's fix): the draft value, with that English
//   - changed on both sides to different values: refused, listing the keys
//   - otherwise the run's rule (current committed > current draft > stale committed >
//     draft), so committed work since the draft that matches today's English is kept
// Refuses while the locale or its map has uncommitted edits, since those have no other copy.
async function acceptDraft({ target, rootDir = ROOT, localesDir = LOCALES }) {
  checkTarget(target)
  if (target === 'es') {
    throw new Error('es.json is hand-authored; never promote a machine draft over it')
  }
  const draft = await readJsonIfExists(resolve(localesDir, `${target}.draft.json`))
  if (!draft) throw new Error(`No ${target}.draft.json to accept`)
  const draftHashes = await readJsonIfExists(resolve(localesDir, `${target}.hashes.json`))
  if (!draftHashes) {
    throw new Error(`${target}.draft.json has no ${target}.hashes.json; rerun the draft`)
  }
  const committedPath = resolve(localesDir, `${target}.json`)
  const mapPath = resolve(localesDir, `${target}.source-hashes.json`)
  requireCommitted(rootDir, [committedPath, mapPath], `${target}.json / its map`, '--accept')

  const source = JSON.parse(await readFile(resolve(localesDir, 'en.json'), 'utf8'))
  const committedTree = await readJsonIfExists(committedPath)
  const committed = flatten(committedTree)
  const reference = committedTree
    ? flatten(
        await loadReference({ target, rootDir, localesDir, committed: committedTree, source })
      )
    : new Map()
  const base = await readJsonIfExists(resolve(localesDir, `${target}.base.draft.json`))
  if (!base)
    throw new Error(`${target}.draft.json has no ${target}.base.draft.json; rerun the draft`)
  const drafted = flatten(draft)
  const draftedHashes = flatten(draftHashes)
  const picks = new Map()
  const counts = { committed: 0, draft: 0 }
  const stale = []
  const conflicts = []
  mapLeaves(source, (p, v) => {
    const h = sha(v)
    const c = committed.get(p)
    const d = drafted.get(p)
    const committedChanged = valueHash(c) !== (base.committed[p] ?? null)
    const draftEdited = valueHash(d) !== (base.written[p] ?? null)
    let pick
    if (committedChanged && draftEdited && c !== d) {
      conflicts.push(p)
      pick = [c, null, 'conflict']
    } else if (draftEdited && typeof d === 'string') pick = [d, base.source[p] ?? null, 'draft']
    else if (typeof c === 'string' && reference.get(p) === h) pick = [c, h, 'committed']
    else if (typeof d === 'string' && draftedHashes.get(p) === h) pick = [d, h, 'draft']
    else if (typeof c === 'string') pick = [c, reference.get(p) ?? null, 'committed']
    else if (typeof d === 'string') pick = [d, draftedHashes.get(p) ?? null, 'draft']
    else pick = [v, null, 'english']
    if (pick[1] !== h) stale.push(p)
    else counts[pick[2]]++
    picks.set(p, pick)
    return v
  })
  if (conflicts.length > 0) {
    throw new Error(
      `${target}.json and the draft both changed these keys since the draft was written: ${conflicts.join(', ')}\n` +
        `Make them agree (edit the draft or ${target}.json), then --accept again. Nothing was written.`
    )
  }
  await writeJson(
    committedPath,
    mapLeaves(source, (p) => picks.get(p)[0])
  )
  await writeJson(
    mapPath,
    sourceMapTree(
      source,
      (p) => picks.get(p)[1],
      (p) => picks.get(p)[0]
    )
  )
  console.log(
    `Wrote ${target}.json: ${counts.draft} key(s) from the draft, ${counts.committed} kept as committed`
  )
  if (stale.length) console.log(`Still not current, retried next run: ${stale.join(', ')}`)
  return { fromDraft: counts.draft, keptCommitted: counts.committed, stale }
}

// Record that the committed translation of each key in `keys` was made from today's
// English (a hand translation). Reads no git history.
async function markCurrent({ target, keys, localesDir = LOCALES }) {
  checkTarget(target)
  const source = JSON.parse(await readFile(resolve(localesDir, 'en.json'), 'utf8'))
  const committedTree = await readJsonIfExists(resolve(localesDir, `${target}.json`))
  if (!committedTree) throw new Error(`No ${target}.json`)
  const committed = flatten(committedTree)
  const sourceFlat = flatten(source)
  for (const k of keys) {
    if (typeof sourceFlat.get(k) !== 'string') throw new Error(`Not a string key in en.json: ${k}`)
    if (typeof committed.get(k) !== 'string') throw new Error(`${target}.json has no ${k}`)
  }
  const mapPath = resolve(localesDir, `${target}.source-hashes.json`)
  const old = readSourceMap(await readJsonIfExists(mapPath))
  const wanted = new Set(keys)
  // Other keys keep an entry only where the old map vouched for today's value; the rest
  // are left to git history (an uncommitted hand edit must not be vouched as unknown).
  const keep = (p) => !wanted.has(p) && vouchedSource(old, p, committed.get(p)) !== undefined
  const updated = sourceMapTree(
    source,
    (p) => (wanted.has(p) ? sha(sourceFlat.get(p)) : keep(p) ? old.source.get(p) : null),
    (p) => (wanted.has(p) || keep(p) ? committed.get(p) : null)
  )
  await writeJson(mapPath, updated)
  console.log(`Recorded ${keys.length} key(s) of ${target}.json as translated from today's en.json`)
}

const USAGE =
  'Usage: node scripts/auto-translate.mjs --target {es|ja|zh} [--fresh] [--dry-run] | --accept | --mark-current k1,k2 | --bootstrap-source-hashes'

// Strict: an unknown or misspelt flag is an error (a typo must not start a real run), and
// the write-only modes refuse --dry-run / --fresh rather than silently ignoring them.
function parseArgs(argv) {
  const opts = { target: null, mode: 'translate', keys: [], fresh: false, dryRun: false }
  const modes = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--target') opts.target = argv[++i]
    else if (a === '--fresh') opts.fresh = true
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--accept') modes.push('accept')
    else if (a === '--bootstrap-source-hashes') modes.push('bootstrap')
    else if (a === '--mark-current') {
      modes.push('mark-current')
      opts.keys = (argv[++i] || '').split(',').filter(Boolean)
      if (opts.keys.length === 0) throw new Error('--mark-current needs a comma-separated key list')
    } else throw new Error(`Unknown argument: ${a}\n${USAGE}`)
  }
  if (!opts.target) throw new Error(USAGE)
  checkTarget(opts.target)
  if (modes.length > 1) throw new Error(`Choose one of --${modes.join(', --')}`)
  if (modes.length === 1) {
    opts.mode = modes[0]
    if (opts.dryRun || opts.fresh) {
      throw new Error(`--${opts.mode} writes files; it does not take --dry-run or --fresh`)
    }
  }
  return opts
}

async function main() {
  const { target, mode, keys, fresh, dryRun } = parseArgs(process.argv.slice(2))
  if (mode === 'accept') return acceptDraft({ target })
  if (mode === 'mark-current') return markCurrent({ target, keys })
  if (mode === 'bootstrap') {
    const path = resolve(LOCALES, `${target}.source-hashes.json`)
    requireCommitted(ROOT, [path], `${target}.source-hashes.json`, '--bootstrap-source-hashes')
    const derived = deriveSourceHashes({ target })
    if (!derived) throw new Error(`No git history for ${target}.json`)
    const values = flatten(JSON.parse(readFileSync(resolve(LOCALES, `${target}.json`), 'utf8')))
    const sources = flatten(derived)
    await writeJson(
      path,
      sourceMapTree(
        derived,
        (p) => sources.get(p),
        (p) => values.get(p)
      )
    )
    console.log(`Wrote ${path}`)
    return
  }
  await runAutoTranslate({ target, fresh, dryRun })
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
  sourceMapTree,
  runAutoTranslate,
  acceptDraft,
  markCurrent,
  parseArgs,
  backupDraft
}
