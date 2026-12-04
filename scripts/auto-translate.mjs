#!/usr/bin/env node
// Translate i18n/locales/en.json into a target locale via local Ollama + Qwen2.5.
// Usage:
//   node scripts/auto-translate.mjs --target {es|ja|zh}
//   node scripts/auto-translate.mjs --target {es|ja|zh} --dry-run
//   node scripts/auto-translate.mjs --target es --fresh   # ignore existing draft, retranslate everything
// Outputs i18n/locales/{target}.draft.json plus a {target}.hashes.json source-hash map.
// Incremental: re-running fills in missing keys AND re-translates any key whose English
// source changed (detected via the hash map); unchanged keys are reused untouched.
// A missing draft, or one behind the committed {target}.json, is seeded from {target}.json with
// hashes from origin/main's en.json; a refused draft is kept as {target}.stale.draft.json.
// To verify an existing locale, run --fresh and diff against the committed file.

import { execFileSync } from 'node:child_process'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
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

// Reuse an existing translation only when it exists AND the English source that
// produced it is unchanged. With no hash map yet (legacy/bootstrap run) we trust
// the existing draft so we never discard good translations on the upgrade run.
function shouldReuse({ existingValue, existingHash, sourceString, haveHashes }) {
  if (existingValue == null) return false
  if (!haveHashes) return true
  return existingHash === sha(sourceString)
}

const failures = []
let haveHashes = false

async function translate(source, targetLang, path) {
  let lastResult = null
  let lastReason = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    let result
    try {
      result = await callOllama(source, targetLang)
    } catch (err) {
      console.warn(`  ${path} attempt ${attempt} HTTP error: ${err.message}`)
      if (attempt === 3) {
        failures.push({ path, source, reason: `HTTP error: ${err.message}` })
        return source
      }
      continue
    }
    const reason = validate(source, result)
    if (!reason) return result
    lastResult = result
    lastReason = reason
    console.warn(`  ${path} attempt ${attempt} rejected (${reason}); retrying`)
  }
  failures.push({ path, source, qwen: lastResult, reason: lastReason })
  console.warn(`  ${path} ALL retries failed — keeping English source as placeholder`)
  return source
}

function shortPreview(s) {
  const flat = s.replace(/\s+/g, ' ').slice(0, 70)
  return flat.length < s.length ? `${flat}...` : flat
}

async function walk(source, existing, existingHashes, targetLang, path, opts = {}) {
  const {
    haveHashes: useHashes = haveHashes,
    translateFn = translate,
    dryRun = false,
    translatedPaths = [],
    reusedCounter = { count: 0 }
  } = opts
  const nextOpts = {
    haveHashes: useHashes,
    translateFn,
    dryRun,
    translatedPaths,
    reusedCounter
  }

  if (Array.isArray(source)) {
    const out = []
    for (let i = 0; i < source.length; i++) {
      const childPath = `${path}[${i}]`
      const existingItem = Array.isArray(existing) ? existing[i] : undefined
      const existingItemHash = Array.isArray(existingHashes) ? existingHashes[i] : undefined
      if (typeof source[i] === 'string') {
        if (
          shouldReuse({
            existingValue: existingItem,
            existingHash: existingItemHash,
            sourceString: source[i],
            haveHashes: useHashes
          })
        ) {
          reusedCounter.count++
          out.push(existingItem)
        } else if (dryRun) {
          translatedPaths.push(childPath)
          console.log(`  [dry-run] would translate ${childPath}`)
          out.push(source[i])
        } else {
          translatedPaths.push(childPath)
          const result = await translateFn(source[i], targetLang, childPath)
          console.log(`  ${childPath} → ${shortPreview(result)}`)
          out.push(result)
        }
      } else {
        out.push(
          await walk(source[i], existingItem, existingItemHash, targetLang, childPath, nextOpts)
        )
      }
    }
    return out
  }
  if (typeof source === 'object' && source !== null) {
    const out = {}
    for (const key of Object.keys(source)) {
      const childPath = path ? `${path}.${key}` : key
      out[key] = await walk(
        source[key],
        existing?.[key],
        existingHashes?.[key],
        targetLang,
        childPath,
        nextOpts
      )
    }
    return out
  }
  if (typeof source === 'string') {
    if (
      shouldReuse({
        existingValue: existing,
        existingHash: existingHashes,
        sourceString: source,
        haveHashes: useHashes
      })
    ) {
      reusedCounter.count++
      return existing
    }
    if (dryRun) {
      translatedPaths.push(path)
      console.log(`  [dry-run] would translate ${path}`)
      return source
    }
    translatedPaths.push(path)
    const result = await translateFn(source, targetLang, path)
    console.log(`  ${path} → ${shortPreview(result)}`)
    return result
  }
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

function readOriginMainEnglish(rootDir = ROOT) {
  for (const ref of ['origin/main:i18n/locales/en.json', 'HEAD:i18n/locales/en.json']) {
    try {
      const raw = execFileSync('git', ['-C', rootDir, 'show', ref], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
      return JSON.parse(raw)
    } catch {
      // try next ref
    }
  }
  return null
}

function isDraftStale({ draft, hashes, committedTarget, originEnHashes, currentEn }) {
  if (Array.isArray(committedTarget)) {
    if (!Array.isArray(draft) || draft.length < committedTarget.length) return true
    for (let i = 0; i < committedTarget.length; i++) {
      if (
        isDraftStale({
          draft: draft[i],
          hashes: Array.isArray(hashes) ? hashes[i] : undefined,
          committedTarget: committedTarget[i],
          originEnHashes: Array.isArray(originEnHashes) ? originEnHashes[i] : undefined,
          currentEn: Array.isArray(currentEn) ? currentEn[i] : undefined
        })
      ) {
        return true
      }
    }
    return false
  }
  if (committedTarget !== null && typeof committedTarget === 'object') {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return true
    for (const key of Object.keys(committedTarget)) {
      if (
        isDraftStale({
          draft: draft[key],
          hashes: hashes?.[key],
          committedTarget: committedTarget[key],
          originEnHashes: originEnHashes?.[key],
          currentEn: currentEn?.[key]
        })
      ) {
        return true
      }
    }
    return false
  }
  if (typeof committedTarget === 'string') {
    if (draft == null) return true
    if (typeof originEnHashes === 'string') {
      if (typeof hashes !== 'string') return true
      const currentHash = typeof currentEn === 'string' ? sha(currentEn) : null
      if (hashes !== originEnHashes && hashes !== currentHash) return true
      // Same English as origin/main but another translation: the committed file was edited later.
      if (hashes === originEnHashes && draft !== committedTarget) return true
    }
  }
  return false
}

async function runAutoTranslate({
  target,
  fresh = false,
  dryRun = false,
  rootDir = ROOT,
  localesDir = LOCALES,
  translateFn = null
}) {
  if (!LANG_NAMES[target]) {
    throw new Error(
      `Unknown target: ${target}. Choose one of ${Object.keys(LANG_NAMES).join(', ')}`
    )
  }
  if (!dryRun && !translateFn) {
    await pingOllama()
  }

  const source = JSON.parse(await readFile(resolve(localesDir, 'en.json'), 'utf8'))
  const draftPath = resolve(localesDir, `${target}.draft.json`)
  const hashPath = resolve(localesDir, `${target}.hashes.json`)
  const committedPath = resolve(localesDir, `${target}.json`)

  let existing = null
  let existingHashes = null
  let useHashes = false
  let mode = 'initial'

  if (!fresh) {
    const committedTarget = existsSync(committedPath)
      ? JSON.parse(await readFile(committedPath, 'utf8'))
      : null
    const originEn = committedTarget ? readOriginMainEnglish(rootDir) : null
    const originEnHashes = originEn ? hashTree(originEn) : null

    if (existsSync(draftPath)) {
      const draft = JSON.parse(await readFile(draftPath, 'utf8'))
      const hashes = existsSync(hashPath) ? JSON.parse(await readFile(hashPath, 'utf8')) : null
      if (
        committedTarget &&
        isDraftStale({ draft, hashes, committedTarget, originEnHashes, currentEn: source })
      ) {
        console.log(
          `Refusing stale ${target}.draft.json (behind ${target}.json / origin/main); seeding from ${target}.json and origin/main en.json`
        )
        existing = committedTarget
        existingHashes = originEnHashes
        useHashes = Boolean(originEnHashes)
        mode = 'seeded-stale-refused'
      } else {
        existing = draft
        existingHashes = hashes
        useHashes = Boolean(hashes)
        mode = 'resumed'
        if (useHashes) {
          console.log(
            `Resuming from ${target}.draft.json (re-translating only missing keys + keys whose English source changed)`
          )
        } else {
          console.log(
            `Resuming from ${target}.draft.json (no ${target}.hashes.json yet — reusing every present key and writing the hash map so future runs detect source edits)`
          )
        }
      }
    } else if (committedTarget) {
      console.log(`Seeding ${target}.draft.json from ${target}.json and origin/main en.json`)
      existing = committedTarget
      existingHashes = originEnHashes
      useHashes = Boolean(originEnHashes)
      mode = 'seeded'
    }
  } else {
    mode = 'fresh'
    console.log(`--fresh: ignoring any existing ${target}.draft.json`)
  }

  console.log(
    `${dryRun ? '[dry-run] Checking' : 'Translating'} en → ${LANG_NAMES[target]} via ${MODEL}\n`
  )
  const translatedPaths = []
  const reusedCounter = { count: 0 }
  const start = Date.now()
  const out = await walk(source, existing, existingHashes, target, '', {
    haveHashes: useHashes,
    translateFn: translateFn || translate,
    dryRun,
    translatedPaths,
    reusedCounter
  })
  const elapsedSec = ((Date.now() - start) / 1000).toFixed(1)

  if (dryRun) {
    console.log(
      `\nDry run: ${translatedPaths.length} key(s) would be translated, ${reusedCounter.count} reused.`
    )
    return { mode, translatedPaths, reusedCount: reusedCounter.count, out }
  }

  if (mode === 'seeded-stale-refused') {
    const backupPath = resolve(localesDir, `${target}.stale.draft.json`)
    await copyFile(draftPath, backupPath)
    console.log(`Kept the refused draft as ${backupPath}`)
  }
  await writeFile(draftPath, JSON.stringify(out, null, 2) + '\n', 'utf8')
  await writeFile(hashPath, JSON.stringify(hashTree(source), null, 2) + '\n', 'utf8')
  console.log(`\nWrote ${draftPath}`)
  console.log(`Wrote ${hashPath}`)
  console.log(`Elapsed: ${elapsedSec}s`)

  if (failures.length > 0) {
    console.log(`\n${failures.length} key(s) kept English as a placeholder (manual review needed):`)
    for (const f of failures) {
      console.log(`  - ${f.path}: ${f.reason}`)
      if (f.qwen) console.log(`      qwen output: ${shortPreview(f.qwen)}`)
    }
  } else {
    console.log(`\nAll keys translated cleanly.`)
  }

  if (existsSync(committedPath)) {
    console.log(`\nVerify by diffing against your committed file:`)
    console.log(`  diff ${committedPath} ${draftPath}`)
  } else {
    console.log(`\nReview the draft, then promote to ${target}.json when satisfied.`)
  }

  return { mode, translatedPaths, reusedCount: reusedCounter.count, out }
}

async function main() {
  const args = process.argv.slice(2)
  const targetIdx = args.indexOf('--target')
  if (targetIdx === -1 || !args[targetIdx + 1]) {
    console.error(
      'Usage: node scripts/auto-translate.mjs --target {es|ja|zh} [--fresh] [--dry-run]'
    )
    process.exit(1)
  }
  const target = args[targetIdx + 1]
  const fresh = args.includes('--fresh')
  const dryRun = args.includes('--dry-run')
  if (!LANG_NAMES[target]) {
    console.error(`Unknown target: ${target}. Choose one of ${Object.keys(LANG_NAMES).join(', ')}`)
    process.exit(1)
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

export { sha, hashTree, shouldReuse, walk, validate, placeholders, isDraftStale, runAutoTranslate }
