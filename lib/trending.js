/**
 * GitHub Trending scraper.
 *
 * GitHub has no public API for the Trending board, so this module parses
 * https://github.com/trending. Every field is optional and degrades to a null /
 * empty value instead of throwing, so a markup tweak on GitHub's side cannot
 * take the whole panel down.
 */

const PERIODS = ['daily', 'weekly', 'monthly']

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
}

export function normalizeSince(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'weekly' || raw === 'week' || raw === 'w') return 'weekly'
  if (raw === 'monthly' || raw === 'month' || raw === 'm') return 'monthly'
  return 'daily'
}

export function isPeriod(value) {
  return PERIODS.includes(value)
}

export function trendingUrl(since) {
  return `https://github.com/trending?since=${normalizeSince(since)}`
}

export function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body.charAt(0) === '#') {
      const hex = body.charAt(1) === 'x' || body.charAt(1) === 'X'
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    const named = ENTITIES[body.toLowerCase()]
    return named === undefined ? match : named
  })
}

export function stripTags(input) {
  return String(input ?? '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
}

export function cleanText(input) {
  return decodeEntities(stripTags(input)).replace(/\s+/g, ' ').trim()
}

/** Parses "1,930", "12.4k", "1.2M" and plain numbers. */
export function parseCount(input) {
  if (!input) return 0
  const raw = String(input).replace(/[, _]/g, '').trim()
  const match = /^([0-9]*\.?[0-9]+)([kKmM]?)$/.exec(raw)
  if (!match) return 0
  const base = Number.parseFloat(match[1])
  if (!Number.isFinite(base)) return 0
  const suffix = match[2].toLowerCase()
  if (suffix === 'k') return Math.round(base * 1000)
  if (suffix === 'm') return Math.round(base * 1000000)
  return Math.round(base)
}

const ARTICLE_RE = /<article\b[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>/g
const REPO_LINK_RE = /href="\/([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)"/g
const BAD_OWNERS = new Set(['login', 'signup', 'topics', 'orgs', 'sponsors', 'settings', 'explore', 'collections', 'trending', 'marketplace', 'features', 'pricing'])

function repoLinkOf(chunk) {
  const heading = chunk.search(/<h2\b/i)
  const scope = heading >= 0 ? chunk.slice(heading) : chunk
  REPO_LINK_RE.lastIndex = 0
  let match = REPO_LINK_RE.exec(scope)
  while (match) {
    const owner = match[1]
    const name = match[2]
    if (!BAD_OWNERS.has(owner.toLowerCase()) && name !== 'stargazers' && name !== 'forks' && name !== 'issues') {
      return { owner, name }
    }
    match = REPO_LINK_RE.exec(scope)
  }
  return null
}

function descriptionOf(chunk) {
  const headingEnd = chunk.search(/<\/h2>/i)
  const scope = headingEnd >= 0 ? chunk.slice(headingEnd + 5) : chunk
  const start = scope.search(/<p\b/i)
  if (start < 0) return ''
  const end = scope.indexOf('</p>', start)
  if (end < 0) return ''
  const text = cleanText(scope.slice(start, end))
  return text.length > 600 ? `${text.slice(0, 597)}…` : text
}

function languageOf(chunk) {
  const span = /<span[^>]*itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/i.exec(chunk)
  const language = span ? cleanText(span[1]) : ''
  let languageColor = ''
  const color = /class="repo-language-color"[^>]*style="[^"]*background-color:\s*(#[0-9a-fA-F]{3,8})/i.exec(chunk)
  if (color) languageColor = color[1]
  return { language: language || null, languageColor: languageColor || null }
}

function countOf(chunk, suffix) {
  const re = new RegExp(`href="\\/[^"]*\\/${suffix}"[^>]*>([\\s\\S]*?)<\\/a>`, 'i')
  const match = re.exec(chunk)
  return match ? parseCount(cleanText(match[1])) : 0
}

function deltaOf(chunk) {
  const match = /([0-9][0-9,.]*)\s+stars?\s+(today|this week|this month)/i.exec(chunk)
  if (!match) return 0
  return parseCount(match[1])
}

/** Parse a Trending HTML document into normalized repository rows. */
export function parseTrendingHtml(html, since) {
  const period = normalizeSince(since)
  const source = String(html ?? '')
  const starts = []
  ARTICLE_RE.lastIndex = 0
  let match = ARTICLE_RE.exec(source)
  while (match) {
    starts.push(match.index + match[0].length)
    match = ARTICLE_RE.exec(source)
  }
  if (!starts.length) return []
  const items = []
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] : source.length
    const chunk = source.slice(start, end)
    const link = repoLinkOf(chunk)
    if (!link) continue
    const { owner, name } = link
    const { language, languageColor } = languageOf(chunk)
    items.push({
      rank: items.length + 1,
      owner,
      name,
      fullName: `${owner}/${name}`,
      url: `https://github.com/${owner}/${name}`,
      description: descriptionOf(chunk) || '—',
      language,
      languageColor,
      stars: countOf(chunk, 'stargazers'),
      forks: countOf(chunk, 'forks'),
      delta: deltaOf(chunk),
      since: period,
    })
  }
  return items
}

function linkedSignal(timeoutMs, outer) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs))
  const relay = () => controller.abort()
  if (outer) {
    if (outer.aborted) controller.abort()
    else outer.addEventListener('abort', relay, { once: true })
  }
  return {
    signal: controller.signal,
    abort() {
      controller.abort()
    },
    dispose() {
      clearTimeout(timer)
      if (outer) outer.removeEventListener('abort', relay)
    },
  }
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, ms))
    if (typeof timer.unref === 'function') timer.unref()
  })
}

function withBudget(promise, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    let timer = null
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(new Error('aborted'))
    }
    timer = setTimeout(() => {
      cleanup()
      reject(new Error(`timed out after ${timeoutMs}ms`))
    }, Math.max(1, timeoutMs))
    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    Promise.resolve(promise).then(
      (value) => {
        cleanup()
        resolve(value)
      },
      (error) => {
        cleanup()
        reject(error)
      },
    )
  })
}

/**
 * Fetch + parse one Trending board.
 *
 * The direct fetch starts immediately. When a Host web-service fallback is
 * available, it is started after hedgeDelayMs (1.5s) if the direct request is
 * still in flight, or immediately if the direct request fails. Both attempts
 * have their own timeout/abort controller; the first valid board wins and
 * cancels the other. This keeps a stalled direct request from consuming the
 * whole budget and leaving the fallback no chance to run.
 */
export async function fetchTrending(since, options = {}) {
  const period = normalizeSince(since)
  const url = trendingUrl(period)
  const errors = []
  const startedAt = Date.now()
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000
  const hedgeDelayMs = Number(options.hedgeDelayMs) >= 0 ? Number(options.hedgeDelayMs) : 1500
  const attempts = []
  let directSucceeded = false

  const directLinked = linkedSignal(timeoutMs, options.signal)
  const directPromise = (async () => {
    try {
      const response = await fetch(url, {
        signal: directLinked.signal,
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': 'Mozilla/5.0 (compatible; dsh-github-trending-masonry)',
          'accept-language': 'en-US,en;q=0.8',
        },
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const items = parseTrendingHtml(text, period)
      if (!items.length) throw new Error('no repository rows in the HTML')
      return { items, via: 'direct' }
    } finally {
      directLinked.dispose()
    }
  })()
  const directSettled = directPromise.then(
    () => {
      directSucceeded = true
    },
    () => {
      /* recorded by the attempt wrapper below */
    },
  )
  attempts.push({
    label: 'direct',
    promise: directPromise,
    cancel() {
      directLinked.abort()
      directLinked.dispose()
    },
  })

  if (typeof options.fallbackFetch === 'function') {
    let fallbackCancel = null
    const fallbackPromise = (async () => {
      // Hedge only if the direct request is still pending after the delay.
      await Promise.race([delay(hedgeDelayMs), directSettled])
      if (directSucceeded) throw new Error('direct attempt already succeeded')
      // The fallback shares the overall time budget: its own timeout covers
      // only what is left after the direct attempt's head start.
      const fallbackTimeoutMs = Math.max(1000, timeoutMs - (Date.now() - startedAt))
      const linked = linkedSignal(fallbackTimeoutMs, options.signal)
      fallbackCancel = () => {
        linked.abort()
        linked.dispose()
      }
      try {
        const text = await withBudget(
          Promise.resolve().then(() => options.fallbackFetch(url, linked.signal)),
          fallbackTimeoutMs,
          linked.signal,
        ).catch((error) => {
          linked.abort()
          throw error
        })
        const items = parseTrendingHtml(text, period)
        if (!items.length) throw new Error('no repository rows in the HTML')
        return { items, via: 'harness-web' }
      } finally {
        linked.dispose()
      }
    })()
    attempts.push({
      label: 'harness-web',
      promise: fallbackPromise,
      cancel() {
        if (fallbackCancel) fallbackCancel()
      },
    })
  }

  try {
    return await Promise.any(
      attempts.map((attempt) =>
        attempt.promise.catch((error) => {
          errors.push(`${attempt.label}: ${error instanceof Error ? error.message : String(error)}`)
          throw error
        }),
      ),
    )
  } catch {
    throw new Error(`could not load ${url} (${errors.join('; ')})`)
  } finally {
    for (const attempt of attempts) {
      try {
        attempt.cancel()
      } catch {
        /* ignore */
      }
    }
  }
}
