/**
 * README enrichment for one Trending board.
 *
 * For every repository this fetches its README, extracts a longer intro and a
 * short feature list, and caches the result on disk. The cache is independent of
 * the board cache: a 30-minute board refresh almost never re-downloads a README,
 * and a Harness restart reuses everything immediately.
 */

import fs from 'node:fs/promises'
import path from 'node:path'

import { extractReadme, fetchReadme } from './readme.js'
import { needsTranslation } from './translate.js'

const CACHE_VERSION = 3
const README_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MISSING_TTL_MS = 6 * 60 * 60 * 1000
const MAX_ENTRIES = 400
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const MAX_README_CACHE_CHARS = 8000
const README_CONCURRENCY = 12
const SUMMARY_CONCURRENCY = 6

function cleanList(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .map((entry) => entry.trim().slice(0, 240))
    .slice(0, 4)
}

function wordsOf(value) {
  return String(value ?? '')
    .toLowerCase()
    .match(/[a-z0-9\u4e00-\u9fff]{3,}/gi) || []
}

function fingerprint(text) {
  let hash = 5381
  const source = String(text ?? '')
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash + source.charCodeAt(index)) >>> 0
  }
  return hash.toString(16)
}

/** Does the README intro already say what the one-line Trending description says? */
function descriptionCovered(description, intro) {
  const descriptionWords = [...new Set(wordsOf(description))]
  if (!descriptionWords.length) return true
  const introWords = new Set(wordsOf(intro))
  const hits = descriptionWords.filter((word) => introWords.has(word)).length
  return hits / descriptionWords.length >= 0.6
}

/**
 * Keep the Trending one-liner as the opening sentence when the README intro
 * talks about something else entirely (setup, usage, badges); it is the most
 * accurate short description of the project.
 */
function composeIntro(description, intro) {
  const pitch = typeof description === 'string' ? description.trim() : ''
  const body = typeof intro === 'string' ? intro.trim() : ''
  if (!pitch || pitch.length < 20) return body || null
  if (!body) return null
  if (descriptionCovered(pitch, body)) return body
  return `${pitch}\n\n${body}`.slice(0, 700)
}

export class ReadmeEnricher {
  constructor(directory) {
    this.directory = directory
    this.file = path.join(directory, 'readme-cache.json')
    this.entries = null
    this.chain = Promise.resolve()
    this.inflight = new Map()
    this.fetchInflight = new Map()
    this.needsPersist = false
  }

  async load() {
    if (this.entries) return this.entries
    try {
      const raw = await fs.readFile(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && parsed.version === CACHE_VERSION && parsed.entries && typeof parsed.entries === 'object') {
        this.entries = parsed.entries
      } else {
        this.entries = {}
      }
    } catch {
      this.entries = {}
    }
    return this.entries
  }

  prune() {
    const entries = this.entries ?? {}
    const now = Date.now()
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry || !Number.isFinite(Number(entry.fetchedAt)) || now - Number(entry.fetchedAt) > MAX_AGE_MS) {
        delete entries[key]
      }
    }
    const keys = Object.keys(entries)
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => Number(entries[a].fetchedAt) - Number(entries[b].fetchedAt))
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach((key) => delete entries[key])
    }
  }

  async persist() {
    const entries = this.entries ?? {}
    const snapshot = JSON.stringify({ version: CACHE_VERSION, updatedAt: new Date().toISOString(), entries })
    this.chain = this.chain.then(async () => {
      try {
        await fs.mkdir(this.directory, { recursive: true })
        const temporary = `${this.file}.tmp-${process.pid}-${Date.now()}`
        await fs.writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600 })
        await fs.rename(temporary, this.file)
      } catch {
        /* the in-memory cache still serves this process */
      }
    })
    return this.chain
  }

  applyCached(item, entry) {
    const rawIntro = typeof entry.intro === 'string' && entry.intro.trim() ? entry.intro : null
    item.intro = composeIntro(item.description, rawIntro)
    item.features = cleanList(entry.features)
    item.image = typeof entry.image === 'string' && entry.image ? entry.image : null
  }

  /** True while a README cache entry is fresh enough to skip a network fetch. */
  entryFresh(entry) {
    if (!entry) return false
    const hasContent = Boolean(entry.intro) || (Array.isArray(entry.features) && entry.features.length > 0)
    const ttl = hasContent ? README_TTL_MS : MISSING_TTL_MS
    return Date.now() - Number(entry.fetchedAt || 0) < ttl
  }

  /** Apply a cached translation only when it matches the current base text. */
  applyCachedTranslation(item, entry, lang) {
    if (!lang || !entry || !entry.translations || typeof entry.translations !== 'object') return false
    const cached = entry.translations[lang]
    if (!cached || typeof cached.key !== 'string') return false
    const baseIntro = typeof item.intro === 'string' ? item.intro : ''
    const baseFeatures = Array.isArray(item.features) ? item.features : []
    const key = fingerprint(`${baseIntro}\u0000${baseFeatures.join('\u0001')}`)
    if (cached.key !== key) return false
    if (typeof cached.intro === 'string' && cached.intro.trim()) item.intro = cached.intro
    if (Array.isArray(cached.features) && cached.features.length) item.features = cached.features
    return true
  }

  /**
   * Apply whatever is already cached for display, with no network or model
   * call. Stale entries stay usable as a fallback until the background refresh
   * replaces them. A generated summary wins over raw README text, a cached
   * translation wins over the untranslated text, and the one-line description
   * is the final fallback.
   */
  applyBestCached(item, entry, lang) {
    if (entry) {
      this.applyCached(item, entry)
      const summary = this.freshSummary(entry, lang, item.description)
      if (summary) this.applySummary(item, summary)
      else this.applyCachedTranslation(item, entry, lang)
    }
    if (!item.intro && typeof item.description === 'string' && item.description.trim()) {
      item.intro = item.description.trim()
    }
  }

  /** Merge cached enrichment into freshly fetched board items (in place). */
  async hydrate(items, options = {}) {
    const list = Array.isArray(items) ? items : []
    const entries = await this.load()
    const lang = options && options.lang
    for (const item of list) {
      if (!item || !item.fullName) continue
      this.applyBestCached(item, entries[item.fullName], lang)
    }
    return list
  }

  /**
   * Translate the composed intro and the feature bullets into `options.lang`,
   * caching the result on the README cache entry. Returns true when something
   * new was translated (so the caller persists the cache).
   */
  async localize(item, entry, options) {
    const translate = options && options.translate
    const lang = options && options.lang
    const deadlineAt = Number(options && options.deadlineAt) > 0 ? Number(options.deadlineAt) : 0
    if (typeof translate !== 'function' || !lang) return false
    const baseIntro = typeof item.intro === 'string' ? item.intro : ''
    const baseFeatures = Array.isArray(item.features) ? item.features : []
    if (!baseIntro && baseFeatures.length === 0) return false

    const key = fingerprint(`${baseIntro}\u0000${baseFeatures.join('\u0001')}`)
    if (!entry.translations || typeof entry.translations !== 'object') entry.translations = {}
    const cached = entry.translations[lang]
    if (cached && cached.key === key) {
      if (typeof cached.intro === 'string' && cached.intro.trim()) item.intro = cached.intro
      if (Array.isArray(cached.features) && cached.features.length) item.features = cached.features
      return false
    }

    // A translation that comes back identical is a no-op (mixed-language or
    // unsupported input); keep the paragraph and try the others independently.
    const callTranslate = async (text) => {
      if (!text || !needsTranslation(text, lang)) return null
      if (deadlineAt && Date.now() >= deadlineAt) return null
      try {
        const out = await translate(text, lang)
        if (out && out.trim() && out.trim() !== text.trim()) return out.trim()
      } catch {
        /* keep the original text */
      }
      return null
    }

    // Bilingual paragraphs (a Chinese description that also carries an English
    // sentence, for example) are translated sentence by sentence.
    const translateOne = async (text) => {
      const direct = await callTranslate(text)
      if (direct) return direct
      const sentences = String(text)
        .split(/(?<=[。！？.!?])\s+/)
        .map((part) => part.trim())
        .filter(Boolean)
      if (sentences.length <= 1) return null
      const translated = []
      let any = false
      for (const sentence of sentences) {
        if (deadlineAt && Date.now() >= deadlineAt) {
          translated.push(sentence)
          continue
        }
        const part = await callTranslate(sentence)
        if (part) {
          translated.push(part)
          any = true
        } else {
          translated.push(sentence)
        }
      }
      return any ? translated.join('') : null
    }

    let intro = null
    let features = null
    let changed = false

    if (baseIntro && needsTranslation(baseIntro, lang)) {
      const paragraphs = baseIntro
        .split(/\n\s*\n/)
        .map((part) => part.trim())
        .filter(Boolean)
      const translated = []
      let any = false
      for (const paragraph of paragraphs) {
        if (deadlineAt && Date.now() >= deadlineAt) {
          translated.push(paragraph)
          continue
        }
        const part = await translateOne(paragraph)
        if (part) {
          translated.push(part)
          any = true
        } else {
          translated.push(paragraph)
        }
      }
      if (any) {
        intro = translated.join('\n\n')
        changed = true
      }
    }

    if (baseFeatures.length && needsTranslation(baseFeatures.join(' '), lang)) {
      const batch = await translateOne(baseFeatures.join('\n'))
      if (batch) {
        const parts = batch
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
        if (parts.length === baseFeatures.length) {
          features = parts
          changed = true
        }
      }
      if (!features) {
        const translated = []
        let any = false
        for (const feature of baseFeatures) {
          if (deadlineAt && Date.now() >= deadlineAt) {
            translated.push(feature)
            continue
          }
          const part = await translateOne(feature)
          if (part) {
            translated.push(part)
            any = true
          } else {
            translated.push(feature)
          }
        }
        if (any) {
          features = translated
          changed = true
        }
      }
    }

    if (!changed) return false
    const record = { key, at: Date.now() }
    if (intro !== null) record.intro = intro
    if (features !== null) record.features = features
    entry.translations[lang] = record
    if (intro !== null) item.intro = intro
    if (features !== null) item.features = features
    return true
  }

  summaryKey(entry, lang, description) {
    return fingerprint(`${(entry && entry.rawExcerpt) || ''}\u0000${description ?? ''}\u0000${lang ?? ''}`)
  }

  freshSummary(entry, lang, description) {
    if (!entry || !entry.summaries || typeof entry.summaries !== 'object') return null
    const record = entry.summaries[lang]
    if (!record || record.key !== this.summaryKey(entry, lang, description)) return null
    return record
  }

  applySummary(item, record) {
    if (record && typeof record.intro === 'string' && record.intro.trim()) item.intro = record.intro
    if (record && Array.isArray(record.features) && record.features.length) item.features = record.features
  }

  /**
   * Ask the configured model for a fluent, complete intro in the panel language.
   * Returns true when a new summary was generated and stored; a cached summary is
   * applied without a model call. Failure simply leaves the deterministic path.
   */
  async summarize(item, entry, options) {
    const summarizer = options && options.summarizer
    const lang = options && options.lang
    const deadlineAt = Number(options && options.deadlineAt) > 0 ? Number(options.deadlineAt) : 0
    if (!summarizer || typeof summarizer.summarize !== 'function' || !lang) return false
    if (deadlineAt && Date.now() >= deadlineAt) return false
    const readme = typeof entry.rawExcerpt === 'string' ? entry.rawExcerpt : ''
    if (!readme.trim()) return false

    const cached = this.freshSummary(entry, lang, item.description)
    if (cached) {
      this.applySummary(item, cached)
      return false
    }

    const key = this.summaryKey(entry, lang, item.description)
    const running = this.inflight.get(key)
    if (running) {
      await running.catch(() => {})
      const again = this.freshSummary(entry, lang, item.description)
      if (again) this.applySummary(item, again)
      return false
    }

    const task = (async () => {
      let result = null
      try {
        result = await summarizer.summarize({
          fullName: item.fullName,
          description: typeof item.description === 'string' ? item.description : '',
          language: typeof item.language === 'string' ? item.language : '',
          readme,
          lang,
          deadlineAt,
        })
      } catch {
        result = null
      }
      if (!result) return false
      if (!entry.summaries || typeof entry.summaries !== 'object') entry.summaries = {}
      entry.summaries[lang] = { key, at: Date.now(), intro: result.intro, features: result.features }
      this.applySummary(item, entry.summaries[lang])
      return true
    })().finally(() => this.inflight.delete(key))
    this.inflight.set(key, task)
    return task
  }

  /**
   * One-time cache upgrade: README entries created before the header-image
   * feature carry no `image` key at all. Fetch the README once more and take
   * only the image — intro/features/summaries/translations stay untouched.
   */
  async upgradeImage(entry, fullName, options) {
    if ('image' in entry) return
    let image = null
    try {
      const raw = await fetchReadme(fullName, options)
      if (raw) image = extractReadme(raw, fullName).image || null
    } catch {
      image = null
    }
    entry.image = image
    this.needsPersist = true
  }

  /**
   * Ensure one README cache entry is fresh. Fetches are deduplicated across
   * concurrent board jobs, so two boards containing the same repository share
   * a single GitHub request.
   */
  async refreshEntry(item, options = {}) {
    const entries = await this.load()
    const key = item.fullName
    const existing = entries[key]
    if (existing && this.entryFresh(existing)) {
      if (!('image' in existing)) await this.upgradeImage(existing, key, options)
      return existing
    }
    const running = this.fetchInflight.get(key)
    if (running) return running
    const task = (async () => {
      let raw = null
      try {
        raw = await fetchReadme(key, options)
      } catch {
        raw = null
      }
      if (raw) {
        const extracted = extractReadme(raw, key)
        entries[key] = {
          fetchedAt: Date.now(),
          intro: extracted.intro,
          features: extracted.features,
          rawExcerpt: String(raw).slice(0, MAX_README_CACHE_CHARS),
          image: extracted.image ?? null,
        }
      } else {
        entries[key] = { fetchedAt: Date.now(), intro: null, features: [], image: null, missing: true }
      }
      this.needsPersist = true
      return entries[key]
    })().finally(() => this.fetchInflight.delete(key))
    this.fetchInflight.set(key, task)
    return task
  }

  /**
   * Stage 1: refresh every missing/stale README with generous concurrency.
   * Network fetches must not wait behind model calls; a missing README simply
   * yields an empty entry and never blocks the rest of the board.
   */
  async fetchReadmes(items, options = {}) {
    const list = Array.isArray(items) ? items : []
    const queue = list.filter((item) => item && item.fullName)
    if (!queue.length) return list
    await this.load()
    const concurrency = Math.max(1, Math.min(24, Number(options.readmeConcurrency) || README_CONCURRENCY))
    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (cursor < queue.length) {
        const item = queue[cursor]
        cursor += 1
        try {
          await this.refreshEntry(item, options)
        } catch {
          /* one unreadable README must never block the rest of the board */
        }
      }
    })
    await Promise.all(workers)
    return list
  }

  /**
   * Stage 2: generate the language-specific summary/translation. The
   * summarizer owns the real model concurrency limit, so these workers can be
   * fully populated with the configured budget.
   */
  async generateSummaries(items, options = {}) {
    const list = Array.isArray(items) ? items : []
    const entries = await this.load()
    const lang = options && options.lang
    const queue = list.filter((item) => item && item.fullName)
    let changed = false
    const concurrency = Math.max(1, Math.min(8, Number(options.summaryConcurrency) || SUMMARY_CONCURRENCY))
    const deadlineAt = Number(options.deadlineAt) > 0 ? Number(options.deadlineAt) : 0
    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (cursor < queue.length) {
        if (deadlineAt && Date.now() >= deadlineAt) return
        const item = queue[cursor]
        cursor += 1
        try {
          const entry = entries[item.fullName]
          if (!entry) continue
          const description = typeof item.description === 'string' ? item.description : ''
          this.applyCached(item, entry)
          if (!item.intro && description.trim()) item.intro = description.trim()
          const summarized = await this.summarize(item, entry, options)
          if (summarized) changed = true
          if (!summarized && !this.freshSummary(entry, lang, description)) {
            if (deadlineAt && Date.now() >= deadlineAt) continue
            if (await this.localize(item, entry, options)) changed = true
          }
        } catch {
          /* keep the deterministic fallback for this item */
        }
      }
    })
    await Promise.all(workers)
    return changed
  }

  /**
   * Pre-mirror the header art of the board's repositories while the model is
   * generating summaries. The caller supplies onImage(url) — the Host wires it
   * to ImageMirror.get. Failures are ignored: images are a nicety and must
   * never delay or fail the enrichment cache.
   */
  async mirrorImages(items, options = {}) {
    const onImage = options && options.onImage
    if (typeof onImage !== 'function') return
    const list = Array.isArray(items) ? items : []
    const entries = await this.load()
    const urls = []
    for (const item of list) {
      const entry = item && entries[item.fullName]
      const image = entry && entry.image
      if (typeof image === 'string' && /^https?:\/\//i.test(image)) urls.push(image)
    }
    const pending = [...new Set(urls)]
    if (!pending.length) return
    const concurrency = Math.max(1, Math.min(8, Number(options.imageConcurrency) || 4))
    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, pending.length) }, async () => {
      while (cursor < pending.length) {
        const url = pending[cursor]
        cursor += 1
        try {
          await onImage(url)
        } catch {
          /* the /image route still retries on demand */
        }
      }
    })
    await Promise.all(workers)
  }

  /**
   * Enrich items in place and return the same array.
   *
   * The two stages are intentionally separate: every README fetch completes
   * before model generation starts, and model waits only occupy summary
   * workers. That removes the old head-of-line stall where a worker could not
   * fetch the next README until its previous summary returned from the model.
   */
  async enrich(items, options = {}) {
    const list = Array.isArray(items) ? items : []
    if (!list.length) return list
    const lang = options && options.lang
    const entries = await this.load()
    for (const item of list) {
      if (item && item.fullName) this.applyBestCached(item, entries[item.fullName], lang)
    }
    await this.fetchReadmes(list, options)
    for (const item of list) {
      if (item && item.fullName) this.applyBestCached(item, entries[item.fullName], lang)
    }
    // Images are fetched in parallel with model work, but the summary cache is
    // persisted as soon as model work finishes: a slow image download must not
    // hold the cache write.
    const imageTask = this.mirrorImages(list, options).catch(() => {})
    const changed = await this.generateSummaries(list, options)
    if (changed || this.needsPersist) {
      this.needsPersist = false
      this.prune()
      await this.persist()
    }
    await imageTask
    return list
  }
}
