/**
 * dsh-github-trending-masonry — Host half.
 *
 * Serves the Web panel:
 *   GET    /dsh-github-trending-masonry/feed?since=daily|weekly|monthly[&refresh=1]
 *   GET    /dsh-github-trending-masonry/state
 *   GET    /dsh-github-trending-masonry/image?repo=owner/name | ?avatar=login
 *   POST   /dsh-github-trending-masonry/star
 *   POST   /dsh-github-trending-masonry/account
 *   DELETE /dsh-github-trending-masonry/account
 *
 * It also owns the durable trend cache (memory + disk), the local starred list,
 * and the optional GitHub account used for one-click starring. On start it
 * warms the board the panel last requested (plus its banner/avatar images)
 * once, so the first panel open after boot paints from disk.
 */

import os from 'node:os'
import path from 'node:path'

import { analyzeRepos } from './lib/analyze.js'
import { FeedCache } from './lib/cache.js'
import { ReadmeEnricher } from './lib/enrich.js'
import { setStar, verifyToken } from './lib/github.js'
import { ImageMirror } from './lib/image-mirror.js'
import { PluginStore } from './lib/store.js'
import { createSummarizer } from './lib/summarize.js'
import { fetchTrending, normalizeSince } from './lib/trending.js'
import { createTranslator, normalizeLang } from './lib/translate.js'

const BASE = '/dsh-github-trending-masonry'
const CREDENTIAL_KEY = 'dsh-github-trending-masonry/github-token'
const DEFAULT_TTL_MINUTES = 30
const DEFAULT_WARMUP_DELAY_MS = 1500
const DEFAULT_ENRICH_DEADLINE_MS = 8000
const DEFAULT_README_TIMEOUT_MS = 12000
const WARMUP_IMAGE_LIMIT = 80
const WARMUP_IMAGE_CONCURRENCY = 4
const MAX_BODY_BYTES = 256 * 1024
const FULL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/
const AVATAR_LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/

export const inject = ['webServer']

function log(ctx, message) {
  try {
    ctx.logger?.info?.(`[github-trending-masonry] ${message}`)
  } catch {
    /* logging must never break the feature */
  }
}

function safeGet(ctx, name) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

function clampInt(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.round(parsed)))
}

function resolveDataDir(config) {
  const configured = typeof config?.dataDir === 'string' ? config.dataDir.trim() : ''
  if (configured) return path.resolve(configured)
  const profileDir = String(process.env.DSH_PROFILE_DIR ?? '').trim()
  if (profileDir) return path.join(profileDir, 'plugin-data', 'github-trending-masonry')
  const profile = String(process.env.DSH_PROFILE ?? '').trim()
  if (profile) return path.join(os.homedir(), '.dsh', 'profiles', profile, 'plugin-data', 'github-trending-masonry')
  return path.join(os.homedir(), '.dsh', 'plugin-data', 'github-trending-masonry')
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', Buffer.byteLength(body))
  res.end(body)
}

function sendError(res, status, message, code) {
  sendJson(res, status, { error: message, code: code ?? 'error' })
}

/**
 * Same-origin / loopback fence for every HTTP route. The connection service is
 * authoritative when present (`connection.requestRejection`); otherwise fall
 * back to the checks the harness itself applies to local routes, so a page on
 * another origin can never reach these handlers. Returns undefined when the
 * request may proceed, or the HTTP status of the refusal.
 */
function refusalOf(ctx, req) {
  const connection = safeGet(ctx, 'connection')
  if (connection && typeof connection.requestRejection === 'function') {
    try {
      const rejected = connection.requestRejection(req)
      if (rejected !== undefined) return rejected
    } catch {
      /* fall through to the local checks below */
    }
  }
  if (!isLoopbackPeer(req.socket?.remoteAddress)) return 403
  const host = req.headers.host
  if (host !== undefined) {
    if (!URL.canParse(`http://${host}`)) return 403
    const name = new URL(`http://${host}`).hostname
    if (name !== 'localhost' && name !== '[::1]' && !/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(name)) return 403
  }
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return 403
  const origin = req.headers.origin
  if (origin === undefined) return undefined
  if (!URL.canParse(origin)) return 403
  return new URL(origin).host === host ? undefined : 403
}

function isLoopbackPeer(address) {
  if (address === undefined) return false
  const plain = String(address).startsWith('::ffff:') ? String(address).slice('::ffff:'.length) : String(address)
  return plain === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(plain)
}

function isJsonRequest(req) {
  const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  return type === 'application/json'
}

function methodNotAllowed(res, allow) {
  res.setHeader('allow', allow)
  sendError(res, 405, `method not allowed; expected ${allow}`, 'method')
}

function queryOf(req) {
  try {
    const url = new URL(String(req.url ?? '/'), 'http://localhost')
    const out = {}
    url.searchParams.forEach((value, key) => {
      out[key] = value
    })
    return out
  } catch {
    return {}
  }
}

function readJsonBody(req) {
  // Local handlers embed a user PAT, so only well-formed JSON requests are
  // accepted: a cross-site HTML form or text/plain fetch cannot be mistaken
  // for an authenticated action.
  if (!isJsonRequest(req)) {
    const error = new Error('content-type must be application/json')
    error.status = 415
    return Promise.reject(error)
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        const error = new Error('request body too large')
        error.status = 413
        fail(error)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const error = new Error('invalid JSON body')
          error.status = 400
          reject(error)
          return
        }
        resolve(parsed)
      } catch {
        const error = new Error('invalid JSON body')
        error.status = 400
        reject(error)
      }
    })
    req.on('error', (error) => fail(error))
  })
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

export function apply(ctx, config = {}) {
  const ttlMinutes = clampInt(config.ttlMinutes, DEFAULT_TTL_MINUTES, 5, 1440)
  const warmupEnabled = config.warmup !== false
  const warmupDelayMs = clampInt(config.warmupDelayMs, DEFAULT_WARMUP_DELAY_MS, 0, 60000)
  const dataDir = resolveDataDir(config)
  const cache = new FeedCache(dataDir, ttlMinutes * 60 * 1000)
  const enricher = new ReadmeEnricher(dataDir)
  const images = new ImageMirror(dataDir)
  const store = new PluginStore(dataDir)
  const translate = createTranslator(ctx, fallbackFetcher)
  const summaryConcurrency = clampInt(config.summaryConcurrency, 6, 1, 8)
  const summaryMaxTokens = clampInt(config.summaryMaxTokens, 800, 256, 1600)
  const summaryInputChars = clampInt(config.summaryInputChars, 3000, 1000, 8000)
  const enrichDeadlineMs = clampInt(config.enrichDeadlineMs, DEFAULT_ENRICH_DEADLINE_MS, 1000, 120000)
  const readmeTimeoutMs = clampInt(config.readmeTimeoutMs, DEFAULT_README_TIMEOUT_MS, 2000, 30000)
  const configuredSummaryRoute =
    typeof config.summaryProvider === 'string' && config.summaryProvider.trim()
    && typeof config.summaryModel === 'string' && config.summaryModel.trim()
      ? { provider: config.summaryProvider.trim(), model: config.summaryModel.trim() }
      : null
  const summarizer = createSummarizer(ctx, {
    enabled: config.summaries !== false,
    routeProvider: summaryRoutePreference,
    timeoutMs: clampInt(config.summaryTimeoutMs, 60000, 15000, 180000),
    concurrency: summaryConcurrency,
    maxTokens: summaryMaxTokens,
    maxInputChars: summaryInputChars,
  })
  const fixedToken = typeof config.token === 'string' && config.token.trim() ? config.token.trim() : null
  let lastWarmup = null
  // Background list refreshes that failed recently are not retried on every
  // poll. This keeps a broken GitHub request from turning into a request loop.
  const refreshFailures = new Map()
  // One background enrichment job per board revision. Completed/failed jobs
  // keep their entry so a later poll can report "done" without restarting work.
  const enrichJobs = new Map()
  // Revisions freshly fetched in this process. A warm disk-cache hit is not
  // re-enriched just because the Host restarted; only a new list triggers the
  // background job (also when a background refresh finishes between polls).
  const refreshedLists = new Map()

  const effect = (setup) => {
    if (typeof ctx.effect === 'function') {
      ctx.effect(setup)
      return
    }
    try {
      setup()
    } catch (error) {
      log(ctx, `registration failed: ${errorMessage(error)}`)
    }
  }

  function credentials() {
    return safeGet(ctx, 'credentials')
  }

  async function resolveToken(options = {}) {
    const allowEnv = options.env !== false
    const creds = credentials()
    if (creds && typeof creds.readRecord === 'function') {
      try {
        const record = await creds.readRecord(CREDENTIAL_KEY)
        if (record && record.kind === 'api-key' && typeof record.key === 'string' && record.key.trim()) return record.key.trim()
      } catch {
        /* fall through to the other token sources */
      }
    }
    const stored = await store.token()
    if (stored) return stored
    if (fixedToken) return fixedToken
    // Ambient environment tokens are for read-only enrichment (README fetch and
    // rate-limit relief). They must never authorize a mutating call: a local
    // page could otherwise star repos on behalf of a CI token.
    if (!allowEnv) return null
    return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null
  }

  async function saveToken(token) {
    const creds = credentials()
    if (creds && typeof creds.modifyRecord === 'function') {
      try {
        await creds.modifyRecord(CREDENTIAL_KEY, async () => ({ kind: 'api-key', key: token }))
        await store.setToken(null)
        return
      } catch (error) {
        log(ctx, `credentials record write failed (${errorMessage(error)}); falling back to the plugin state file`)
      }
    }
    await store.setToken(token)
  }

  async function clearToken() {
    const creds = credentials()
    if (creds && typeof creds.deleteRecord === 'function') {
      try {
        await creds.deleteRecord(CREDENTIAL_KEY)
      } catch {
        /* ignore: the fallback file is cleared below */
      }
    }
    await store.setToken(null)
  }

  async function accountView() {
    const token = await resolveToken({ env: false })
    if (!token) return { configured: false, login: null, avatarUrl: null }
    let meta = await store.account()
    if (!meta) {
      try {
        const verified = await verifyToken(token)
        meta = await store.setAccount(verified)
      } catch (error) {
        return { configured: true, login: null, avatarUrl: null, error: errorMessage(error), code: error?.code ?? 'error' }
      }
    }
    if (!meta) return { configured: true, login: null, avatarUrl: null }
    return { configured: true, login: meta.login, avatarUrl: meta.avatarUrl, verifiedAt: meta.verifiedAt }
  }

  async function statePayload() {
    return { account: await accountView(), stars: await store.listStars() }
  }

  function normalizeModelRoute(input) {
    if (!input || typeof input !== 'object') return null
    const provider = typeof input.provider === 'string' ? input.provider.trim().slice(0, 200) : ''
    const model = typeof input.model === 'string' ? input.model.trim().slice(0, 300) : ''
    return provider && model ? { provider, model } : null
  }

  function currentDefaultSummaryRoute() {
    const selection = safeGet(ctx, 'agentDefaultModel')
    try {
      const current = selection && typeof selection.currentSelection === 'function' ? selection.currentSelection() : null
      return normalizeModelRoute(current)
    } catch {
      return null
    }
  }

  /**
   * Resolve the summary route for the next model call.
   *   saved UI route  -> use it
   *   explicit default -> current DSH default (even over legacy config)
   *   no saved preference -> config summaryProvider/summaryModel, else current default
   */
  async function summaryRoutePreference() {
    const stored = await store.summaryRoute()
    let route = null
    if (stored.defined) {
      route = stored.route || currentDefaultSummaryRoute()
    } else if (configuredSummaryRoute) {
      route = configuredSummaryRoute
    } else {
      route = currentDefaultSummaryRoute()
    }
    if (!route) return null
    const think = await store.summaryThinkLevel()
    return think ? { ...route, reasoningEffort: think } : route
  }

  let modelCatalogCache = null
  let modelCatalogCacheAt = 0

  /** Build a browser-safe catalog from the live LLM registry; cached briefly. */
  async function buildSummaryModelCatalog() {
    if (modelCatalogCache && Date.now() - modelCatalogCacheAt < 30000) return modelCatalogCache
    const groups = []
    const failures = []
    const llm = safeGet(ctx, 'llm')
    if (llm && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
      let providers = []
      try {
        providers = await llm.listProviders()
      } catch (error) {
        failures.push({ id: '', name: '', message: errorMessage(error) })
      }
      for (const provider of Array.isArray(providers) ? providers : []) {
        if (!provider || typeof provider.id !== 'string' || !provider.id) continue
        const providerName = typeof provider.name === 'string' && provider.name ? provider.name : provider.id
        try {
          const models = await llm.listModels(provider.id)
          const entries = []
          for (const model of Array.isArray(models) ? models : []) {
            if (!model || typeof model.id !== 'string' || !model.id) continue
            const entry = {
              id: model.id,
              name: typeof model.name === 'string' && model.name ? model.name : model.id,
            }
            if (typeof model.description === 'string' && model.description) entry.description = model.description.slice(0, 500)
            let reasoning = null
            let reasoningKnown = false
            if (typeof llm.resolveModelInfo === 'function') {
              try {
                const resolved = await llm.resolveModelInfo(provider.id, model.id)
                if (resolved && typeof resolved === 'object') reasoningKnown = true
                if (resolved && resolved.reasoning && Array.isArray(resolved.reasoning.efforts)) {
                  reasoning = {
                    efforts: resolved.reasoning.efforts.map((effort) => ({
                      id: String(effort.id ?? ''),
                      name: String(effort.name ?? effort.id ?? ''),
                      ...(typeof effort.description === 'string' ? { description: effort.description } : {}),
                    })),
                  }
                  if (typeof resolved.reasoning.defaultEffort === 'string') reasoning.defaultEffort = resolved.reasoning.defaultEffort
                }
              } catch {
                /* the model stays selectable without reasoning metadata */
              }
            }
            if (!reasoning && model.reasoning && Array.isArray(model.reasoning.efforts)) {
              reasoning = {
                efforts: model.reasoning.efforts.map((effort) => ({
                  id: String(effort.id ?? ''),
                  name: String(effort.name ?? effort.id ?? ''),
                })),
              }
              if (typeof model.reasoning.defaultEffort === 'string') reasoning.defaultEffort = model.reasoning.defaultEffort
              reasoningKnown = true
            }
            if (reasoning) entry.reasoning = reasoning
            entry.reasoningKnown = reasoningKnown
            const badge = typeof model.badge === 'string'
              ? model.badge
              : model.badge && typeof model.badge === 'object' && typeof model.badge.label === 'string'
                ? model.badge.label
                : ''
            if (badge) entry.badge = badge.slice(0, 40)
            entries.push(entry)
          }
          groups.push({ id: provider.id, name: providerName, models: entries })
        } catch (error) {
          failures.push({ id: provider.id, name: providerName, message: errorMessage(error) })
        }
      }
    } else {
      failures.push({ id: '', name: '', message: 'model catalog unavailable' })
    }
    const catalog = { groups, failures, routableProviders: groups.map((group) => group.id) }
    if (groups.length) {
      modelCatalogCache = catalog
      modelCatalogCacheAt = Date.now()
    }
    return catalog
  }

  async function summarySettingsPayload() {
    const preference = await store.summaryRoute()
    const thinkLevel = await store.summaryThinkLevel()
    const defaultRoute = currentDefaultSummaryRoute()
    let route = null
    let source = 'none'
    if (preference.defined) {
      if (preference.route) {
        route = preference.route
        source = 'selected'
      } else if (defaultRoute) {
        route = defaultRoute
        source = 'default'
      }
    } else if (configuredSummaryRoute) {
      route = configuredSummaryRoute
      source = 'config'
    } else if (defaultRoute) {
      route = defaultRoute
      source = 'default'
    }
    const catalog = await buildSummaryModelCatalog()
    return {
      ok: true,
      route,
      source,
      selected: preference.route,
      default: defaultRoute,
      configRoute: configuredSummaryRoute,
      thinkLevel,
      groups: catalog.groups,
      failures: catalog.failures,
    }
  }

  async function handleSettings(req, res) {
    if (req.method === 'GET') {
      sendJson(res, 200, await summarySettingsPayload())
      return
    }
    if (req.method !== 'POST') return methodNotAllowed(res, 'GET, POST')
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      sendError(res, error?.status ?? 400, errorMessage(error), 'bad_request')
      return
    }
    const hasThink = Object.prototype.hasOwnProperty.call(body, 'thinkLevel')
    let thinkLevel = null
    if (hasThink) {
      if (body.thinkLevel !== null && typeof body.thinkLevel !== 'string') {
        sendError(res, 400, 'thinkLevel must be a string or null', 'bad_think_level')
        return
      }
      thinkLevel = typeof body.thinkLevel === 'string' ? body.thinkLevel.trim().slice(0, 80) || null : null
    }
    const hasRouteFields = body.provider !== undefined || body.model !== undefined
      || (body.route !== undefined && body.route !== null)
    let route = null
    let updateRoute = false
    if (String(body.mode ?? '').trim().toLowerCase() === 'default') {
      route = null
      updateRoute = true
    } else if (hasRouteFields) {
      route = normalizeModelRoute(body.route && typeof body.route === 'object' ? body.route : body)
      if (!route) {
        sendError(res, 400, 'provider and model are required (or mode:"default")', 'missing_model')
        return
      }
      updateRoute = true
    } else if (!hasThink) {
      sendError(res, 400, 'provider and model are required (or mode:"default")', 'missing_model')
      return
    }
    try {
      if (updateRoute) await store.setSummaryRoute(route)
      if (hasThink) await store.setSummaryThinkLevel(thinkLevel)
    } catch (error) {
      sendError(res, 500, errorMessage(error), 'settings_write_failed')
      return
    }
    if (updateRoute) log(ctx, route ? `summary model set to ${route.provider}/${route.model}` : 'summary model follows the current default')
    if (hasThink) log(ctx, thinkLevel ? `summary Think level set to ${thinkLevel}` : 'summary Think level follows the model default')
    sendJson(res, 200, await summarySettingsPayload())
  }


  function fallbackFetcher() {
    const webService = safeGet(ctx, 'web')
    if (!webService || typeof webService.fetch !== 'function') return undefined
    return async (url, signal) => {
      const result = await webService.fetch({ url }, signal)
      const body = result && result.body
      return typeof body === 'string' ? body : String((body && body.content) ?? '')
    }
  }

  function cacheKeyOf(since, lang) {
    return `${since}-${lang}`
  }

  /** The list layer is only the Trending scrape plus deterministic analysis. */
  function boardLoader(since) {
    return async () => {
      const { items } = await fetchTrending(since, { fallbackFetch: fallbackFetcher() })
      return analyzeRepos(items)
    }
  }

  function rememberListFailure(key, storedAt, error) {
    refreshFailures.set(key, { storedAt, message: errorMessage(error), at: Date.now() })
  }

  function backgroundRefresh(since, key, storedAt) {
    const task = cache.refresh(key, boardLoader(since))
    task.then(
      (fetched) => {
        refreshFailures.delete(key)
        refreshedLists.set(key, fetched.storedAt)
      },
      async (error) => {
        try {
          const current = await cache.peek(key)
          if (current && current.storedAt === storedAt) {
            rememberListFailure(key, storedAt, error)
          }
        } catch {
          /* ignore: the next open retries anyway */
        }
        log(ctx, `background feed refresh failed for ${key}: ${errorMessage(error)}`)
      },
    )
  }

  /**
   * Load the list layer.
   *
   * - fresh cache: return it immediately;
   * - stale cache, normal open: return it immediately and refresh in the
   *   background (stale-while-revalidate);
   * - explicit refresh / warmup / first load: wait for the list fetch only.
   *
   * The returned record never includes model work. Enrichment is a separate
   * layer merged by prepareBoard(), so a slow summarizer cannot hold up the
   * Trending rows.
   */
  async function loadBoard(since, lang, options = {}) {
    const key = cacheKeyOf(since, lang)
    const cached = await cache.peek(key)
    const age = cache.ageMs(cached)
    const fresh = Boolean(cached && age <= cache.ttlMs)
    const forceRefresh = Boolean(options.forceRefresh)
    let record = cached || null
    let cacheState = 'hit'
    let refreshing = false
    let warning = null

    if (cached && fresh && !forceRefresh) {
      record = cached
    } else if (cached && !forceRefresh && !options.awaitFresh) {
      const failure = refreshFailures.get(key)
      const backingOff = failure && failure.storedAt === cached.storedAt && Date.now() - failure.at < 30_000
      if (backingOff) {
        warning = `refresh failed, serving the cached board: ${failure.message}`
      } else if (!cache.isRefreshing(key)) {
        refreshFailures.delete(key)
        backgroundRefresh(since, key, cached.storedAt)
      }
      refreshing = cache.isRefreshing(key)
      if (!refreshing) {
        // The background refresh may have committed between our peek and the
        // in-flight check. Re-read so a poll never gets stuck on the old
        // record with no "refreshing" flag to continue polling on.
        const latest = await cache.peek(key)
        if (latest && latest.storedAt !== cached.storedAt) {
          record = latest
        } else {
          const failure = refreshFailures.get(key)
          if (failure && failure.storedAt === cached.storedAt) {
            warning = `refresh failed, serving the cached board: ${failure.message}`
          }
        }
      }
    } else {
      try {
        record = await cache.refresh(key, boardLoader(since))
        refreshedLists.set(key, record.storedAt)
        cacheState = 'miss'
        refreshFailures.delete(key)
      } catch (error) {
        if (!cached) throw error
        record = cached
        cacheState = 'hit'
        warning = `refresh failed, serving the cached board: ${errorMessage(error)}`
        rememberListFailure(key, cached.storedAt, error)
      }
    }

    if (!record) throw new Error('feed cache is empty')
    const recordAge = cache.ageMs(record)
    return {
      record,
      cacheKey: key,
      cacheState,
      ageMs: recordAge,
      stale: recordAge > cache.ttlMs,
      refreshing,
      warning,
    }
  }

  /**
   * Store the merge of list rows + cached enrichment in the response items,
   * then make sure a background job will fill in what is still missing.
   */
  async function prepareBoard(since, lang, options = {}) {
    const board = await loadBoard(since, lang, options)
    const record = board.record
    const items = record.items.map((item) => (item && typeof item === 'object' ? { ...item } : item))
    await enricher.hydrate(items, { lang })

    let enrich = { state: 'idle' }
    const freshlyFetched = refreshedLists.get(board.cacheKey) === record.storedAt
    if (!board.refreshing && options.enrich !== false && freshlyFetched) {
      enrich = ensureEnrichment(since, lang, record.storedAt, items)
    }
    return { ...board, items, enrich }
  }

  /**
   * Start (or inspect) the single background enrichment job for one board
   * revision. The job starts synchronously before the first await, so two
   * concurrent feed requests cannot launch duplicate work.
   */
  function ensureEnrichment(since, lang, rev, items) {
    const key = cacheKeyOf(since, lang)
    const existing = enrichJobs.get(key)
    if (existing && existing.rev === rev) {
      return { state: existing.status === 'running' ? 'pending' : 'done' }
    }
    const startedAt = Date.now()
    const job = {
      rev,
      status: 'running',
      startedAt,
      deadlineAt: startedAt + enrichDeadlineMs,
      deadlineHit: false,
      taskDone: false,
      error: null,
      task: null,
      promise: null,
    }
    enrichJobs.set(key, job)
    const working = (Array.isArray(items) ? items : []).map((item) => ({ ...item }))
    job.task = (async () => {
      try {
        const token = await resolveToken()
        await enricher.enrich(working, {
          token,
          fallbackFetch: fallbackFetcher(),
          lang,
          translate,
          summarizer,
          summaryConcurrency,
          readmeTimeoutMs,
          deadlineAt: job.deadlineAt,
          onImage: (url) => images.get(url),
        })
      } catch (error) {
        job.error = errorMessage(error)
        log(ctx, `background enrichment failed for ${key}: ${job.error}`)
      }
    })()

    // The panel stops polling at the soft deadline. The task above keeps
    // running: after the deadline no new model call is started, in-flight calls
    // finish and write the cache, and the next open/refresh re-hydrates them.
    job.promise = new Promise((resolve) => {
      let settled = false
      let timer = null
      const settle = () => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        job.status = 'done'
        resolve()
      }
      timer = setTimeout(() => {
        job.deadlineHit = true
        log(ctx, `enrichment deadline (${enrichDeadlineMs}ms) reached for ${key}; remaining work continues in background`)
        settle()
      }, enrichDeadlineMs)
      if (typeof timer.unref === 'function') timer.unref()
      job.task.then(
        () => {
          job.taskDone = true
          settle()
        },
        () => {
          job.taskDone = true
          settle()
        },
      )
    })
    return { state: 'pending' }
  }

  /**
   * Startup warmup: the first panel open after boot should not pay for a
   * cold scrape. A little after the Host starts, the board the panel last
   * requested is refreshed through the normal TTL path (a fresh cache is a
   * cheap no-op) and its banner/avatar images are pre-mirrored, so the first
   * open is served entirely from disk.
   */
  async function warmupFeed() {
    const startedAt = Date.now()
    try {
      const hint = await store.feedHint()
      const since = normalizeSince(hint && hint.since)
      const lang = normalizeLang(hint && hint.lang)
      const key = cacheKeyOf(since, lang)
      const result = await prepareBoard(since, lang, { awaitFresh: true, enrich: true })
      // Warmup is background work, so it may wait for the model to finish.
      // The panel never waits for this job; it polls /feed for progress. Use
      // the full task (not the soft-deadline promise) so image pre-mirroring
      // includes READMEs whose summaries are still finishing.
      const job = enrichJobs.get(key)
      if (job && job.task) await job.task
      const record = await cache.peek(key)
      const items = await enricher.hydrate(
        (record ? record.items : result.items).map((item) => (item && typeof item === 'object' ? { ...item } : item)),
        { lang },
      )
      const urls = []
      for (const item of items) {
        if (typeof item.image === 'string' && /^https?:\/\//i.test(item.image)) urls.push(item.image)
        if (AVATAR_LOGIN_RE.test(String(item.owner ?? ''))) urls.push(`https://github.com/${encodeURIComponent(item.owner)}.png?size=96`)
      }
      const pending = [...new Set(urls)].slice(0, WARMUP_IMAGE_LIMIT)
      let mirrored = 0
      let failures = 0
      const drain = async () => {
        for (let url = pending.shift(); url !== undefined; url = pending.shift()) {
          try {
            await images.get(url)
            mirrored += 1
          } catch {
            failures += 1
          }
        }
      }
      await Promise.all(Array.from({ length: WARMUP_IMAGE_CONCURRENCY }, drain))
      lastWarmup = {
        at: new Date().toISOString(),
        since,
        lang,
        cache: result.cacheState,
        repos: items.length,
        mirrored,
        failures,
        ms: Date.now() - startedAt,
      }
      log(ctx, `warmup done (${since}/${lang}, cache=${result.cacheState}, ${items.length} repos, ${mirrored} images${failures ? `, ${failures} failed` : ''}, ${lastWarmup.ms}ms)`)
    } catch (error) {
      log(ctx, `warmup skipped: ${errorMessage(error)}`)
    }
  }

  async function handleFeed(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const query = queryOf(req)
    const since = normalizeSince(query.since)
    const lang = normalizeLang(query.lang)
    void store.rememberFeed(since, lang).catch(() => {})
    const forceRefresh = query.refresh === '1' || query.refresh === 'true'
    const enrich = query.enrich !== '0' && query.enrich !== 'false'
    let result
    try {
      result = await prepareBoard(since, lang, { forceRefresh, enrich })
    } catch (error) {
      sendError(res, 502, errorMessage(error), 'feed')
      return
    }
    const payload = {
      since,
      lang,
      generatedAt: new Date(result.record.storedAt).toISOString(),
      cache: { state: result.cacheState, ageMs: result.ageMs, ttlMs: cache.ttlMs },
      items: result.items,
    }
    if (result.refreshing) payload.refreshing = true
    if (result.enrich && result.enrich.state !== 'idle') payload.enrich = result.enrich
    if (result.warning) payload.warning = result.warning
    if (result.stale) payload.stale = true
    sendJson(res, 200, payload)
  }

  async function handleState(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    sendJson(res, 200, await statePayload())
  }

  /**
   * GET /image?repo=owner/name — the mirrored README header art of one
   * repository; GET /image?avatar=login — a mirrored owner avatar.
   *
   * Bytes come from the local mirror with immutable cache headers, so a feed
   * refresh never re-downloads an unchanged picture: the project keeps its
   * image URL, the URL keeps its mirror file, the browser keeps its cache
   * entry. A first request downloads once; a download failure answers 502
   * and the panel falls back to loading the original remote URL itself.
   */
  async function handleImage(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const query = queryOf(req)
    let sourceUrl = ''
    if (query.repo) {
      const fullName = String(query.repo).trim()
      if (!FULL_NAME_RE.test(fullName)) {
        sendError(res, 400, 'invalid repository full name', 'invalid_repo')
        return
      }
      const entries = await enricher.load()
      const image = entries[fullName] && entries[fullName].image
      if (typeof image !== 'string' || !image.trim()) {
        sendError(res, 404, 'this repository has no mirrored header image', 'no_image')
        return
      }
      sourceUrl = image.trim()
    } else if (query.avatar) {
      const login = String(query.avatar).trim()
      if (!AVATAR_LOGIN_RE.test(login)) {
        sendError(res, 400, 'invalid GitHub account name', 'invalid_login')
        return
      }
      sourceUrl = `https://github.com/${encodeURIComponent(login)}.png?size=96`
    } else {
      sendError(res, 400, 'a repo or avatar query parameter is required', 'bad_request')
      return
    }
    let entry
    try {
      entry = await images.get(sourceUrl)
    } catch (error) {
      sendError(res, 502, `image mirror failed: ${errorMessage(error)}`, 'image_fetch')
      return
    }
    const etag = `"${entry.hash}"`
    if (String(req.headers['if-none-match'] ?? '') === etag) {
      res.statusCode = 304
      res.setHeader('etag', etag)
      res.setHeader('cache-control', 'public, max-age=31536000, immutable')
      res.end()
      return
    }
    let bytes
    try {
      bytes = await images.read(entry)
    } catch (error) {
      sendError(res, 502, `image read failed: ${errorMessage(error)}`, 'image_read')
      return
    }
    res.statusCode = 200
    res.setHeader('content-type', entry.contentType)
    res.setHeader('cache-control', 'public, max-age=31536000, immutable')
    res.setHeader('etag', etag)
    res.setHeader('last-modified', new Date(Number(entry.at) || Date.now()).toUTCString())
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('content-security-policy', "default-src 'none'; sandbox")
    res.setHeader('content-length', String(bytes.length))
    res.end(bytes)
  }

  async function handleHealth(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    sendJson(res, 200, {
      ok: true,
      version: '0.3.0',
      dataDir,
      ttlMinutes,
      summaries: summarizer.health(),
      warmup: lastWarmup,
    })
  }

  function sanitizeRepoInput(repo) {
    if (!repo || typeof repo !== 'object') return null
    return {
      fullName: typeof repo.fullName === 'string' ? repo.fullName : undefined,
      owner: typeof repo.owner === 'string' ? repo.owner : undefined,
      name: typeof repo.name === 'string' ? repo.name : undefined,
      url: typeof repo.url === 'string' ? repo.url : undefined,
      description: typeof repo.description === 'string' ? repo.description : undefined,
      language: typeof repo.language === 'string' ? repo.language : undefined,
      languageColor: typeof repo.languageColor === 'string' ? repo.languageColor : undefined,
      stack: Array.isArray(repo.stack) ? repo.stack.filter((entry) => typeof entry === 'string').slice(0, 8) : undefined,
      intro: typeof repo.intro === 'string' ? repo.intro.slice(0, 1400) : undefined,
      features: Array.isArray(repo.features) ? repo.features.filter((entry) => typeof entry === 'string').slice(0, 4) : undefined,
      image: typeof repo.image === 'string' && /^https?:\/\//i.test(repo.image.trim()) ? repo.image.trim().slice(0, 600) : undefined,
      category: typeof repo.category === 'string' ? repo.category : undefined,
      categoryZh: typeof repo.categoryZh === 'string' ? repo.categoryZh : undefined,
      categoryEn: typeof repo.categoryEn === 'string' ? repo.categoryEn : undefined,
    }
  }

  async function handleStar(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      sendError(res, error?.status ?? 400, errorMessage(error), 'bad_request')
      return
    }
    const fullName = String(body.fullName ?? '').trim()
    if (!FULL_NAME_RE.test(fullName)) {
      sendError(res, 400, 'invalid repository full name', 'invalid_repo')
      return
    }
    const action = body.action === 'unstar' ? 'unstar' : 'star'
    const repoInput = sanitizeRepoInput(body.repo)
    const existing = await store.starEntry(fullName)
    // Mutations never fall back to an ambient token: only a token the user
    // explicitly connected (or configured) may star on their behalf.
    const token = await resolveToken({ env: false })

    if (action === 'unstar' && existing && existing.mode === 'local') {
      await store.unstar(fullName)
      sendJson(res, 200, { ok: true, starred: false, ...(await statePayload()) })
      return
    }

    if (token) {
      try {
        await setStar(token, fullName, action === 'star')
      } catch (error) {
        sendError(res, 502, errorMessage(error), error?.code ?? 'github_error')
        return
      }
      if (action === 'star') {
        const source = repoInput || existing || {}
        await store.star({ ...source, fullName, mode: 'github' })
      } else {
        await store.unstar(fullName)
      }
    } else if (action === 'star') {
      if (!repoInput) {
        sendError(res, 400, 'repo metadata is required while no GitHub account is connected', 'missing_repo')
        return
      }
      await store.star({ ...repoInput, fullName, mode: 'local' })
    } else {
      await store.unstar(fullName)
    }

    sendJson(res, 200, { ok: true, starred: action === 'star', ...(await statePayload()) })
  }

  async function handleConnect(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      sendError(res, error?.status ?? 400, errorMessage(error), 'bad_request')
      return
    }
    const token = String(body.token ?? '').trim()
    if (!token) {
      sendError(res, 400, 'a GitHub personal access token is required', 'missing_token')
      return
    }
    let verified
    try {
      verified = await verifyToken(token)
    } catch (error) {
      sendError(res, error?.code === 'invalid_token' ? 400 : 502, errorMessage(error), error?.code ?? 'github_error')
      return
    }
    await saveToken(token)
    await store.setAccount(verified)
    log(ctx, `GitHub account connected: ${verified.login}`)
    sendJson(res, 200, { ok: true, ...(await statePayload()) })
  }

  async function handleDisconnect(req, res) {
    if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
    await clearToken()
    await store.setAccount(null)
    log(ctx, 'GitHub account disconnected; the local collection is kept')
    sendJson(res, 200, { ok: true, ...(await statePayload()) })
  }

  function route(pathname, handler) {
    return { kind: 'exact', path: pathname, handler }
  }

  // Every route is unauthenticated at the transport level (webServer has no
  // admission control of its own), so each handler independently refuses
  // cross-site and non-loopback requests before touching state or credentials.
  function guard(req, res) {
    const rejected = refusalOf(ctx, req)
    if (rejected === undefined) return true
    sendError(res, rejected, 'request origin is not allowed', 'forbidden')
    return false
  }

  const web = safeGet(ctx, 'webServer')
  if (!web || typeof web.register !== 'function') {
    log(ctx, 'webServer service unavailable — the panel routes were not registered')
    return
  }

  const routes = [
    route(`${BASE}/feed`, handleFeed),
    route(`${BASE}/state`, handleState),
    route(`${BASE}/health`, handleHealth),
    route(`${BASE}/image`, handleImage),
    route(`${BASE}/star`, handleStar),
    route(`${BASE}/settings`, handleSettings),
    route(`${BASE}/account`, (req, res) => (req.method === 'DELETE' ? handleDisconnect(req, res) : handleConnect(req, res))),
  ]

  // Keep a single guarded wrapper in front of every registered route, so a new
  // route cannot accidentally ship without the fence.
  for (const definition of routes) {
    const handler = definition.handler
    effect(() =>
      web.register({
        ...definition,
        handler: (req, res) => {
          if (guard(req, res)) handler(req, res)
        },
      }),
    )
  }

  if (warmupEnabled) {
    effect(() => {
      const timer = setTimeout(() => {
        void warmupFeed()
      }, warmupDelayMs)
      if (typeof timer.unref === 'function') timer.unref()
      return () => clearTimeout(timer)
    })
  }

  log(ctx, `ready (data=${dataDir}, ttl=${ttlMinutes}m, warmup=${warmupEnabled ? `${warmupDelayMs}ms` : 'off'}, token=${fixedToken ? 'config' : 'auto'})`)
}
