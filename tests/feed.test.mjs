// Regression tests for the two-phase feed: the list layer must be served
// before model-written summaries finish, stale lists must be usable while a
// background refresh runs, and README fetches must not queue behind slow model
// calls inside the enricher.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'
import { ReadmeEnricher } from '../lib/enrich.js'

const BASE = '/dsh-github-trending-masonry'

function response(status, body, contentType = 'text/plain') {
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

function trendingHtml(fullNames, chinese = false) {
  const rows = fullNames
    .map((fullName) => {
      const description = chinese
        ? `这是 ${fullName} 的中文项目描述，用于验证刷新流程和缓存展示。`
        : `Description for ${fullName} demo project.`
      return `<article class="Box-row">
  <h2><a href="/${fullName}">${fullName.split('/')[1]}</a></h2>
  <p>${description}</p>
  <span itemprop="programmingLanguage">TypeScript</span>
  <a href="/${fullName}/stargazers">1,234</a>
  <a href="/${fullName}/forks">56</a>
  <span>7 stars today</span>
</article>`
    })
    .join('\n')
  return `<!DOCTYPE html><html><body>${rows}</body></html>`
}

function feedItem(fullName, description = `这是 ${fullName} 的中文项目描述，用于验证刷新流程和缓存展示。`) {
  const [owner, name] = fullName.split('/')
  return {
    rank: 1,
    owner,
    name,
    fullName,
    url: `https://github.com/${fullName}`,
    description,
    language: 'TypeScript',
    languageColor: '#3178c6',
    stars: 100,
    forks: 5,
    delta: '10 stars today',
    since: 'daily',
  }
}

function readmeEntry(intro, extra = {}) {
  return {
    fetchedAt: Date.now(),
    intro,
    features: ['缓存展示功能', '后台刷新功能'],
    rawExcerpt: `# Demo\n\n${intro}`,
    image: null,
    ...extra,
  }
}

function readmeCache(entries) {
  return { version: 3, updatedAt: new Date().toISOString(), entries }
}

function boot(options = {}) {
  const dataDir = options.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-feed-'))
  if (options.readmeCache) {
    fs.writeFileSync(path.join(dataDir, 'readme-cache.json'), JSON.stringify(options.readmeCache), 'utf8')
  }
  if (options.feed) {
    for (const [name, record] of Object.entries(options.feed)) {
      fs.writeFileSync(path.join(dataDir, `feed-${name}.json`), JSON.stringify(record), 'utf8')
    }
  }
  const registered = []
  const ctx = {
    get(name) {
      if (name === 'webServer') return { register: (definition) => registered.push(definition) }
      if (name === 'llm') return options.llm
      return undefined
    },
    effect(fn) {
      fn()
    },
    logger: { info() {} },
  }
  apply(ctx, {
    dataDir,
    warmup: false,
    ttlMinutes: 5,
    summaryProvider: 'test-provider',
    summaryModel: 'test-model',
    summaryTimeoutMs: 15000,
    ...(options.config || {}),
  })
  const definition = registered.find((route) => route.path === `${BASE}/feed`)
  const call = (query = '') =>
    new Promise((resolve) => {
      const res = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
          this.headers[String(name).toLowerCase()] = value
        },
        end(body) {
          resolve({ status: this.statusCode, body: body ? JSON.parse(String(body)) : null })
        },
      }
      definition.handler(
        {
          method: 'GET',
          url: `${BASE}/feed${query}`,
          headers: { host: '127.0.0.1:51976', 'sec-fetch-site': 'same-origin' },
          socket: { remoteAddress: '127.0.0.1' },
        },
        res,
      )
    })
  return {
    dataDir,
    call,
    dispose() {
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

function stubFetch(handler) {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push(String(url))
    return handler(String(url), init)
  }
  return {
    calls,
    restore() {
      globalThis.fetch = original
    },
  }
}

async function until(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return predicate()
}

/** An LLM stub whose first (and only) generation waits for the test to release it. */
function gatedLlm() {
  let release
  let calls = 0
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const llm = {
    async prepareCall() {
      return {
        config: {},
        async *stream(options) {
          calls += 1
          await gate
          const prompt = String(options.messages?.[0]?.content?.[0]?.text ?? '')
          const fullName = /Repository: ([^\n]+)/.exec(prompt)?.[1] || 'unknown'
          yield {
            type: 'text-delta',
            text: JSON.stringify({
              intro: `这是测试模型为 ${fullName} 生成的完整中文简介，长度足够并通过卡片的校验要求。`,
              features: ['生成特性一', '生成特性二', '生成特性三'],
            }),
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
    async *stream() {},
  }
  return {
    llm,
    release: () => release(),
    calls: () => calls,
  }
}

test('feed returns the list immediately while a slow summary runs, then fills it in on poll', { timeout: 6000 }, async () => {
  const { llm, release, calls } = gatedLlm()
  const app = boot({
    readmeCache: readmeCache({
      'octo/demo': readmeEntry('README 中的项目介绍，说明这是一个演示项目并解释它的用途。', { features: ['演示功能一', '演示功能二'] }),
    }),
    llm,
  })
  const stub = stubFetch((url) => {
    if (url.startsWith('https://github.com/trending')) return response(200, trendingHtml(['octo/demo']), 'text/html')
    return response(404, '')
  })
  try {
    const started = Date.now()
    const first = await app.call('?since=daily&lang=zh')
    const elapsed = Date.now() - started
    assert.equal(first.status, 200)
    assert.ok(elapsed < 800, `feed waited ${elapsed}ms for the slow model` )
    assert.equal(first.body.cache.state, 'miss')
    assert.equal(first.body.enrich?.state, 'pending')
    assert.equal(first.body.items.length, 1)
    assert.ok(!first.body.items[0].intro.includes('测试模型'), 'summary should still be pending')
    const reachedModel = await until(() => calls() > 0, 1000)
    assert.equal(reachedModel, true, 'the background job never reached the model')
    assert.equal(calls(), 1, 'the background job should have reached the model once')

    release()
    const done = await until(async () => {
      const poll = await app.call('?since=daily&lang=zh')
      return poll.body.enrich?.state === 'done' ? poll : null
    })
    assert.ok(done, 'enrichment never reached done')
    assert.match(done.body.items[0].intro, /测试模型为 octo\/demo 生成/)
    assert.equal(done.body.cache.state, 'hit')
  } finally {
    release()
    stub.restore()
    app.dispose()
  }
})

test('a stale board is returned immediately and the list refresh runs in the background', { timeout: 6000 }, async () => {
  const oldRecord = {
    version: 4,
    storedAt: Date.now() - 2 * 60 * 60 * 1000,
    since: 'daily',
    items: [feedItem('old/repo')],
  }
  const app = boot({
    feed: { 'daily-zh': oldRecord },
    readmeCache: readmeCache({
      'old/repo': readmeEntry('这是旧仓库的中文缓存简介，用于验证先返回旧榜单的行为。'),
      'new/repo': readmeEntry('这是新仓库的中文缓存简介，用于验证后台刷新完成后的展示。'),
    }),
    config: { summaries: false },
  })
  let releaseTrending
  const stub = stubFetch((url) => {
    if (url.startsWith('https://github.com/trending')) {
      return new Promise((resolve) => {
        releaseTrending = () => resolve(response(200, trendingHtml(['new/repo'], true), 'text/html'))
      })
    }
    return response(404, '')
  })
  try {
    const started = Date.now()
    const first = await app.call('?since=daily&lang=zh')
    assert.ok(Date.now() - started < 800, 'stale feed waited for the background scrape')
    assert.equal(first.body.cache.state, 'hit')
    assert.equal(first.body.refreshing, true)
    assert.equal(first.body.items[0].fullName, 'old/repo')
    assert.match(first.body.items[0].intro, /旧仓库的中文缓存简介/)
    assert.ok(releaseTrending, 'the background scrape never started')

    releaseTrending()
    const fresh = await until(async () => {
      const poll = await app.call('?since=daily&lang=zh')
      const item = poll.body.items && poll.body.items[0]
      return item && item.fullName === 'new/repo' && poll.body.refreshing !== true ? poll : null
    })
    assert.ok(fresh, 'background refresh never replaced the stale list')
    assert.match(fresh.body.items[0].intro, /新仓库的中文缓存简介/)
    assert.equal(fresh.body.enrich?.state, 'pending')

    const done = await until(async () => {
      const poll = await app.call('?since=daily&lang=zh')
      return poll.body.enrich?.state === 'done' ? poll : null
    })
    assert.ok(done, 'background enrichment never settled')
  } finally {
    if (releaseTrending) releaseTrending()
    stub.restore()
    app.dispose()
  }
})

test('README fetches are not held behind slow model calls', { timeout: 8000 }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-pipe-'))
  const enricher = new ReadmeEnricher(dataDir)
  const originalFetch = globalThis.fetch
  const readmeFetches = []
  let releaseSummaries
  let summaryCalls = 0
  const gate = new Promise((resolve) => {
    releaseSummaries = resolve
  })
  globalThis.fetch = async (url) => {
    const target = String(url)
    if (target.startsWith('https://raw.githubusercontent.com/')) {
      readmeFetches.push(target)
      const match = /raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/HEAD\/README\.md/.exec(target)
      const name = match ? match[1] : 'owner/repo'
      return response(
        200,
        `# ${name}\n\n${name} is a helpful demo project that does one useful thing reliably and keeps doing it for a long time.\n\n## Features\n- Fast setup\n- Small footprint\n- Safe defaults\n`
      )
    }
    throw new Error(`unexpected fetch: ${target}`)
  }
  let work = null
  try {
    const items = Array.from({ length: 10 }, (_, index) => ({
      fullName: `owner/repo${index}`,
      owner: 'owner',
      name: `repo${index}`,
      description: `Demo project number ${index} for the pipeline test.`,
      language: 'TypeScript',
    }))
    const summarizer = {
      summarize: async () => {
        summaryCalls += 1
        await gate
        return {
          intro: '这是一个由测试模型生成的中文简介，长度足够通过校验并应用到卡片上。',
          features: ['生成特性一', '生成特性二', '生成特性三'],
        }
      },
    }
    work = enricher.enrich(items, {
      summarizer,
      lang: 'zh',
      translate: async () => null,
      token: null,
      summaryConcurrency: 4,
    })
    const fetchedAll = await until(() => readmeFetches.length >= 10, 3000)
    assert.equal(fetchedAll, true, `only ${readmeFetches.length}/10 READMEs were fetched while summaries were blocked`)
    assert.ok(summaryCalls > 0, 'model work never started')
    releaseSummaries()
    await work
    for (const item of items) assert.match(item.intro, /测试模型生成/)
    const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'readme-cache.json'), 'utf8'))
    assert.equal(Object.keys(persisted.entries).length, 10)
  } finally {
    releaseSummaries()
    if (work) await work.catch(() => {})
    globalThis.fetch = originalFetch
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('enrichment stops at the soft deadline and exposes late summaries on a later read', { timeout: 8000 }, async () => {
  const { llm, release, calls } = gatedLlm()
  const app = boot({
    readmeCache: readmeCache({
      'octo/one': readmeEntry('第一个仓库的中文缓存介绍，说明这个演示项目用于验证软截止行为。'),
      'octo/two': readmeEntry('第二个仓库的中文缓存介绍，说明这个演示项目用于验证软截止行为。'),
    }),
    llm,
    config: { summaryConcurrency: 1, enrichDeadlineMs: 1000 },
  })
  const stub = stubFetch((url) => {
    if (url.startsWith('https://github.com/trending')) {
      return response(200, trendingHtml(['octo/one', 'octo/two']), 'text/html')
    }
    return response(404, '')
  })
  try {
    const first = await app.call('?since=daily&lang=zh')
    assert.equal(first.status, 200)
    assert.equal(first.body.enrich?.state, 'pending')
    const reached = await until(() => calls() > 0, 1000)
    assert.equal(reached, true, 'the background job never reached the model')

    const done = await until(async () => {
      const poll = await app.call('?since=daily&lang=zh')
      return poll.body.enrich?.state === 'done' ? poll : null
    }, 3000)
    assert.ok(done, 'enrichment never hit its soft deadline')
    assert.ok(!done.body.items[0].intro.includes('测试模型'), 'the in-flight summary should still be pending at the deadline')
    assert.equal(calls(), 1, 'the queued second item must not start before the deadline')

    release()
    const late = await until(async () => {
      const poll = await app.call('?since=daily&lang=zh')
      return poll.body.items.some((item) => /测试模型为 octo\/one 生成/.test(item.intro)) ? poll : null
    }, 3000)
    assert.ok(late, 'the late summary was never exposed on a later read')
    assert.equal(calls(), 1, 'no queued item may start a model call after the deadline')
  } finally {
    release()
    stub.restore()
    app.dispose()
  }
})

test('header art is pre-mirrored while summaries run without holding up the summary cache', { timeout: 8000 }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-images-'))
  const enricher = new ReadmeEnricher(dataDir)
  const originalFetch = globalThis.fetch
  let releaseSummary = () => {}
  let releaseImage = () => {}
  const summaryGate = new Promise((resolve) => {
    releaseSummary = resolve
  })
  const imageGate = new Promise((resolve) => {
    releaseImage = resolve
  })
  const imageCalls = []
  let summaryCalls = 0
  let finished = false
  let work = null
  globalThis.fetch = async (url) => {
    const target = String(url)
    if (target.startsWith('https://raw.githubusercontent.com/')) {
      return response(
        200,
        '# Demo\n\n![banner](https://example.com/banner.png)\n\nDemo is a helpful project that does one useful thing reliably and keeps doing it for a long time.\n',
      )
    }
    throw new Error(`unexpected fetch: ${target}`)
  }
  try {
    const items = [
      { fullName: 'owner/pic', owner: 'owner', name: 'pic', description: 'Demo project for image prefetch.', language: 'TypeScript' },
    ]
    const summarizer = {
      summarize: async () => {
        summaryCalls += 1
        await summaryGate
        return {
          intro: '这是一个由测试模型生成的中文简介，长度足够通过校验并应用到卡片上。',
          features: ['生成特性一', '生成特性二', '生成特性三'],
        }
      },
    }
    work = enricher.enrich(items, {
      summarizer,
      lang: 'zh',
      translate: async () => null,
      token: null,
      onImage: async (url) => {
        imageCalls.push(url)
        await imageGate
      },
    })
    work.then(
      () => {
        finished = true
      },
      () => {
        finished = true
      },
    )
    const started = await until(() => summaryCalls > 0 && imageCalls.length === 1, 3000)
    assert.equal(started, true, 'summary and image pre-mirroring should start together after the README stage')
    assert.deepEqual(imageCalls, ['https://example.com/banner.png'])

    releaseSummary()
    const persisted = await until(() => {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, 'readme-cache.json'), 'utf8'))
        return parsed.entries['owner/pic']?.summaries?.zh ? parsed : null
      } catch {
        return null
      }
    }, 3000)
    assert.ok(persisted, 'summary cache should be persisted before slow image mirroring finishes')
    assert.equal(finished, false, 'enrich should still be waiting for the image task')

    releaseImage()
    await work
    assert.equal(finished, true)
  } finally {
    releaseSummary()
    releaseImage()
    if (work) await work.catch(() => {})
    globalThis.fetch = originalFetch
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
