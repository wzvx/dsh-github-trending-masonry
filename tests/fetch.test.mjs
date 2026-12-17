// Regressions for the slower-tail fixes: README lookups have one total
// deadline and race their fallback routes; Trending hedges the direct request
// with the Host transport instead of letting a stalled direct fetch use the
// whole budget.
import assert from 'node:assert/strict'
import test from 'node:test'

import { fetchReadme } from '../lib/readme.js'
import { fetchTrending } from '../lib/trending.js'

function response(status, body = '', contentType = 'text/plain') {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name) {
        return String(name).toLowerCase() === 'content-type' ? contentType : null
      },
    },
    text: async () => String(body),
  }
}

function waitForAbort(init) {
  return new Promise((_, reject) => {
    const signal = init && init.signal
    if (!signal) return
    if (signal.aborted) {
      reject(new Error('aborted'))
      return
    }
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  })
}

function delayed(ms, value) {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

function trendingHtml(fullNames) {
  const rows = fullNames
    .map(
      (fullName) => `<article class="Box-row">
  <h2><a href="/${fullName}">${fullName.split('/')[1]}</a></h2>
  <p>Description for ${fullName} demo project.</p>
  <span itemprop="programmingLanguage">TypeScript</span>
  <a href="/${fullName}/stargazers">1,234</a>
  <a href="/${fullName}/forks">56</a>
  <span>7 stars today</span>
</article>`,
    )
    .join('\n')
  return `<!DOCTYPE html><html><body>${rows}</body></html>`
}

const RAW = 'https://raw.githubusercontent.com/acme/demo/HEAD/'
const API = 'https://api.github.com/repos/acme/demo/readme'
const RST_TEXT = '# Demo\n\nThis RST README explains a helpful project with enough text to pass the validator.\n'
const FALLBACK_TEXT = '# Demo\n\nThis Host-fetched README explains a helpful project with enough text to pass the validator.\n'

test('README lookup races API and raw variants within one budget', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    calls.push(target)
    if (target === `${RAW}README.md`) return response(404, '')
    if (target === API || target === `${RAW}readme.md` || target === `${RAW}readme.rst`) return waitForAbort(init)
    if (target === `${RAW}README.rst`) return delayed(30, response(200, RST_TEXT))
    throw new Error(`unexpected fetch: ${target}`)
  }
  try {
    const started = Date.now()
    const result = await fetchReadme('acme/demo', { readmeTimeoutMs: 1500 })
    const elapsed = Date.now() - started
    assert.equal(result, RST_TEXT)
    assert.ok(elapsed < 700, `README lookup waited ${elapsed}ms despite a fast variant`)
    assert.ok(calls.includes(API), 'the API candidate should start alongside the variants')
    assert.ok(calls.includes(`${RAW}readme.md`), 'lowercase variants should not wait for the stalled API')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('README lookup races the Host fallback alongside stalled candidates', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    if (target === `${RAW}README.md`) return response(404, '')
    return waitForAbort(init)
  }
  try {
    const started = Date.now()
    const result = await fetchReadme('acme/demo', {
      readmeTimeoutMs: 1500,
      fallbackFetch: async () => {
        await delayed(20, null)
        return FALLBACK_TEXT
      },
    })
    const elapsed = Date.now() - started
    assert.equal(result, FALLBACK_TEXT)
    assert.ok(elapsed < 700, `Host fallback waited ${elapsed}ms behind stalled candidates`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('README lookup gives up at the total deadline even if a fallback ignores abort', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    if (String(url) === `${RAW}README.md`) return response(404, '')
    return waitForAbort(init)
  }
  try {
    const started = Date.now()
    const result = await fetchReadme('acme/demo', {
      readmeTimeoutMs: 150,
      fallbackFetch: () => new Promise(() => {}),
    })
    const elapsed = Date.now() - started
    assert.equal(result, null)
    assert.ok(elapsed < 800, `README lookup took ${elapsed}ms for a 150ms budget`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Trending starts the Host fallback after the hedge delay when direct stalls', async () => {
  const originalFetch = globalThis.fetch
  const html = trendingHtml(['acme/demo'])
  let fallbackCalls = 0
  globalThis.fetch = async (url, init = {}) => waitForAbort(init)
  try {
    const started = Date.now()
    const result = await fetchTrending('daily', {
      timeoutMs: 2000,
      hedgeDelayMs: 60,
      fallbackFetch: async () => {
        fallbackCalls += 1
        await delayed(20, null)
        return html
      },
    })
    const elapsed = Date.now() - started
    assert.equal(result.via, 'harness-web')
    assert.equal(result.items.length, 1)
    assert.equal(fallbackCalls, 1)
    assert.ok(elapsed >= 60, `fallback started too early (${elapsed}ms)`)
    assert.ok(elapsed < 700, `fallback did not rescue the stalled direct request (${elapsed}ms)`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Trending does not start the Host fallback when direct succeeds', async () => {
  const originalFetch = globalThis.fetch
  const html = trendingHtml(['acme/demo'])
  let fallbackCalls = 0
  globalThis.fetch = async () => response(200, html, 'text/html')
  try {
    const result = await fetchTrending('daily', {
      timeoutMs: 1000,
      hedgeDelayMs: 100,
      fallbackFetch: async () => {
        fallbackCalls += 1
        return html
      },
    })
    assert.equal(result.via, 'direct')
    assert.equal(fallbackCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Trending starts the Host fallback immediately when direct fails', async () => {
  const originalFetch = globalThis.fetch
  const html = trendingHtml(['acme/demo'])
  let fallbackCalls = 0
  globalThis.fetch = async () => {
    throw new Error('direct blocked')
  }
  try {
    const started = Date.now()
    const result = await fetchTrending('daily', {
      timeoutMs: 1000,
      hedgeDelayMs: 1000,
      fallbackFetch: async () => {
        fallbackCalls += 1
        return html
      },
    })
    const elapsed = Date.now() - started
    assert.equal(result.via, 'harness-web')
    assert.equal(fallbackCalls, 1)
    assert.ok(elapsed < 500, `fallback waited for the hedge delay after a fast failure (${elapsed}ms)`)
  } finally {
    globalThis.fetch = originalFetch
  }
})
