// The summary model can be chosen from the GitHub account dialog. The default
// follows the current DSH model; an explicit choice is persisted in state.json
// and applies to subsequent background summary calls without a plugin restart.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'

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

function trendingHtml(fullNames) {
  const rows = fullNames
    .map((fullName) => `<article class="Box-row">
  <h2><a href="/${fullName}">${fullName.split('/')[1]}</a></h2>
  <p>Description for ${fullName} demo project.</p>
  <span itemprop="programmingLanguage">TypeScript</span>
  <a href="/${fullName}/stargazers">1,234</a>
  <a href="/${fullName}/forks">56</a>
  <span>7 stars today</span>
</article>`)
    .join('\n')
  return `<!DOCTYPE html><html><body>${rows}</body></html>`
}

function readmeCache(entries) {
  return { version: 3, updatedAt: new Date().toISOString(), entries }
}

function readmeEntry(intro) {
  return {
    fetchedAt: Date.now(),
    intro,
    features: ['缓存展示功能', '后台刷新功能'],
    rawExcerpt: `# Demo\n\n${intro}`,
    image: null,
  }
}

function stubFetch() {
  const original = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://github.com/trending')) {
      return response(200, trendingHtml(['octo/demo']), 'text/html')
    }
    return response(404, '')
  }
  return {
    restore() {
      globalThis.fetch = original
    },
  }
}

async function until(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return predicate()
}

/** LLM stub with a catalog plus a streaming summary response. */
function makeLlm(captures) {
  return {
    async listProviders() {
      return [
        { id: 'default-p', name: 'Default Provider' },
        { id: 'fast-p', name: 'Fast Provider' },
      ]
    },
    async listModels(provider) {
      if (provider === 'default-p') {
        return [
          { id: 'default-m', name: 'Default Model', description: 'The current reasoning default.' },
          { id: 'other-m', name: 'Other Default Model' },
        ]
      }
      return [
        { id: 'fast-m', name: 'Fast Model', description: 'A quicker non-reasoning model.' },
      ]
    },
    async resolveModelInfo(provider, model) {
      if (provider === 'default-p') {
        return {
          reasoning: {
            efforts: [
              { id: 'off', name: 'Off', description: 'Turn reasoning off.' },
              { id: 'low', name: 'Low', description: 'Prefer for routine tasks.' },
              { id: 'high', name: 'High', description: 'The default balance.' },
              { id: 'max', name: 'Max', description: 'Reserve for the hardest tasks.' },
            ],
          },
        }
      }
      return { reasoning: undefined }
    },
    async prepareCall(config, signal, adjust) {
      const model = config.provider === 'default-p'
        ? {
            reasoning: {
              efforts: [
                { id: 'off', name: 'Off' },
                { id: 'low', name: 'Low' },
                { id: 'high', name: 'High' },
                { id: 'max', name: 'Max' },
              ],
            },
          }
        : undefined
      const controls = typeof adjust === 'function' ? adjust({}, model) : {}
      const capture = { config, controls, options: null }
      captures.push(capture)
      return {
        config: {},
        async *stream(options) {
          capture.options = options
          yield {
            type: 'text-delta',
            text: JSON.stringify({
              intro: '这是一个由测试模型生成的完整中文简介，长度足够通过卡片校验并清楚说明这个项目的主要用途与适用对象。',
              features: ['生成特性一', '生成特性二', '生成特性三'],
            }),
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
    async *stream() {},
  }
}

function boot(options = {}) {
  const dataDir = options.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-settings-'))
  if (options.readmeCache) {
    fs.writeFileSync(path.join(dataDir, 'readme-cache.json'), JSON.stringify(options.readmeCache), 'utf8')
  }
  const registered = []
  const llm = options.llm
  const ctx = {
    get(name) {
      if (name === 'webServer') return { register: (definition) => registered.push(definition) }
      if (name === 'llm') return llm
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => (options.currentSelection || { provider: 'default-p', model: 'default-m' }) }
      }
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
    summaryTimeoutMs: 15000,
    ...(options.config || {}),
  })

  const call = (route, request = {}) =>
    new Promise((resolve) => {
      const [pathPart, queryPart = ''] = route.split('?')
      const definition = registered.find((entry) => entry.path === BASE + pathPart)
      if (!definition) {
        resolve({ status: 404, body: null, headers: {} })
        return
      }
      const method = request.method || 'GET'
      const hasBody = request.body !== undefined
      const payload = hasBody ? JSON.stringify(request.body) : ''
      const req = {
        method,
        url: `${BASE}${pathPart}${queryPart ? '?' + queryPart : ''}`,
        headers: {
          host: '127.0.0.1:51976',
          'sec-fetch-site': 'same-origin',
          ...(hasBody ? { 'content-type': 'application/json' } : {}),
          ...(request.headers || {}),
        },
        socket: { remoteAddress: '127.0.0.1' },
        on(event, handler) {
          if (event === 'data' && payload) handler(Buffer.from(payload))
          if (event === 'end') handler()
        },
        destroy() {},
      }
      const res = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
          this.headers[String(name).toLowerCase()] = value
        },
        end(bodyText) {
          resolve({
            status: this.statusCode,
            body: bodyText ? JSON.parse(String(bodyText)) : null,
            headers: this.headers,
          })
        },
      }
      try {
        definition.handler(req, res)
      } catch (error) {
        resolve({ status: 500, body: { error: error?.message || String(error) }, headers: {} })
      }
    })

  return {
    dataDir,
    call,
    dispose() {
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

test('GET /settings exposes the current default model and the live catalog', async () => {
  const captures = []
  const app = boot({ llm: makeLlm(captures) })
  try {
    const result = await app.call('/settings')
    assert.equal(result.status, 200)
    assert.equal(result.body.source, 'default')
    assert.deepEqual(result.body.route, { provider: 'default-p', model: 'default-m' })
    assert.deepEqual(result.body.default, { provider: 'default-p', model: 'default-m' })
    assert.equal(result.body.selected, null)
    assert.equal(result.body.thinkLevel, null)
    assert.deepEqual(result.body.groups.map((group) => group.id), ['default-p', 'fast-p'])
    const defaultGroup = result.body.groups[0]
    const fastGroup = result.body.groups[1]
    assert.equal(defaultGroup.models[0].name, 'Default Model')
    assert.ok(defaultGroup.models[0].reasoning, 'reasoning metadata should survive the projection')
    assert.deepEqual(defaultGroup.models[0].reasoning.efforts.map((effort) => effort.id), ['off', 'low', 'high', 'max'])
    assert.equal(fastGroup.models[0].name, 'Fast Model')
    assert.equal(fastGroup.models[0].reasoning, undefined)
    assert.equal(fastGroup.models[0].reasoningKnown, true)
  } finally {
    app.dispose()
  }
})

test('POST /settings persists a chosen route and an explicit follow-default choice', async () => {
  const captures = []
  const app = boot({ llm: makeLlm(captures) })
  try {
    const selected = await app.call('/settings', {
      method: 'POST',
      body: { provider: 'fast-p', model: 'fast-m' },
    })
    assert.equal(selected.status, 200)
    assert.equal(selected.body.source, 'selected')
    assert.deepEqual(selected.body.selected, { provider: 'fast-p', model: 'fast-m' })
    assert.deepEqual(selected.body.route, { provider: 'fast-p', model: 'fast-m' })
    const stored = JSON.parse(fs.readFileSync(path.join(app.dataDir, 'state.json'), 'utf8'))
    assert.deepEqual(stored.summaryRoute, { provider: 'fast-p', model: 'fast-m' })

    // A fresh Host instance loading the same dataDir sees the persisted choice.
    const reloaded = boot({ dataDir: app.dataDir, llm: makeLlm([]) })
    const afterRestart = await reloaded.call('/settings')
    assert.equal(afterRestart.status, 200)
    assert.equal(afterRestart.body.source, 'selected')
    assert.deepEqual(afterRestart.body.route, { provider: 'fast-p', model: 'fast-m' })

    const followed = await app.call('/settings', { method: 'POST', body: { mode: 'default' } })
    assert.equal(followed.status, 200)
    assert.equal(followed.body.source, 'default')
    assert.equal(followed.body.selected, null)
    assert.deepEqual(followed.body.route, { provider: 'default-p', model: 'default-m' })
    const storedAfter = JSON.parse(fs.readFileSync(path.join(app.dataDir, 'state.json'), 'utf8'))
    assert.equal(storedAfter.summaryRoute, null)

    const invalid = await app.call('/settings', { method: 'POST', body: { provider: 'fast-p' } })
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.code, 'missing_model')
    const wrongMethod = await app.call('/settings', { method: 'PUT' })
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.allow, 'GET, POST')
  } finally {
    app.dispose()
  }
})

async function runRoutePreference(preference, config, expected) {
  const captures = []
  const app = boot({
    llm: makeLlm(captures),
    config,
    readmeCache: readmeCache({
      'octo/demo': readmeEntry('README 中的项目介绍，说明这是一个演示项目并解释它的用途。'),
    }),
  })
  const stub = stubFetch()
  try {
    if (preference === 'selected') {
      const saved = await app.call('/settings', {
        method: 'POST',
        body: { provider: 'fast-p', model: 'fast-m' },
      })
      assert.equal(saved.status, 200)
      assert.equal(saved.body.source, 'selected')
    } else if (preference === 'default') {
      const saved = await app.call('/settings', { method: 'POST', body: { mode: 'default' } })
      assert.equal(saved.status, 200)
      assert.equal(saved.body.source, 'default')
    }
    const first = await app.call('/feed?since=daily&lang=zh')
    assert.equal(first.status, 200)
    const done = await until(async () => {
      const poll = await app.call('/feed?since=daily&lang=zh')
      return poll.body && poll.body.enrich && poll.body.enrich.state === 'done' ? poll : null
    })
    assert.ok(done, 'the background enrichment job did not finish')
    assert.ok(captures.length >= 1, 'the summary model was never called')
    assert.equal(captures[0].config.provider, expected.provider)
    assert.equal(captures[0].config.model, expected.model)
  } finally {
    stub.restore()
    app.dispose()
  }
}

test('legacy summaryProvider/summaryModel config is used when no UI choice exists', { timeout: 8000 }, async () => {
  await runRoutePreference('none', { summaryProvider: 'cfg-p', summaryModel: 'cfg-m' }, { provider: 'cfg-p', model: 'cfg-m' })
})

test('a model chosen in the account dialog overrides the legacy config for the next summary', { timeout: 8000 }, async () => {
  await runRoutePreference('selected', { summaryProvider: 'cfg-p', summaryModel: 'cfg-m' }, { provider: 'fast-p', model: 'fast-m' })
})

test('following the current default explicitly overrides a legacy config', { timeout: 8000 }, async () => {
  await runRoutePreference('default', { summaryProvider: 'cfg-p', summaryModel: 'cfg-m' }, { provider: 'default-p', model: 'default-m' })
})

test('Think level can be saved independently, persists, and clears without changing the model choice', async () => {
  const app = boot({ llm: makeLlm([]) })
  try {
    const initial = await app.call('/settings')
    assert.equal(initial.body.thinkLevel, null)

    const chosen = await app.call('/settings', { method: 'POST', body: { thinkLevel: 'off' } })
    assert.equal(chosen.status, 200)
    assert.equal(chosen.body.source, 'default')
    assert.equal(chosen.body.thinkLevel, 'off')
    let stored = JSON.parse(fs.readFileSync(path.join(app.dataDir, 'state.json'), 'utf8'))
    assert.equal(stored.summaryThinkLevel, 'off')
    assert.equal(stored.summaryRoute, undefined)

    const withModel = await app.call('/settings', {
      method: 'POST',
      body: { provider: 'fast-p', model: 'fast-m', thinkLevel: 'high' },
    })
    assert.equal(withModel.status, 200)
    assert.equal(withModel.body.source, 'selected')
    assert.equal(withModel.body.thinkLevel, 'high')

    const reloaded = boot({ dataDir: app.dataDir, llm: makeLlm([]) })
    const afterRestart = await reloaded.call('/settings')
    assert.equal(afterRestart.status, 200)
    assert.equal(afterRestart.body.thinkLevel, 'high')
    assert.deepEqual(afterRestart.body.route, { provider: 'fast-p', model: 'fast-m' })

    const cleared = await app.call('/settings', { method: 'POST', body: { thinkLevel: null } })
    assert.equal(cleared.status, 200)
    assert.equal(cleared.body.thinkLevel, null)
    assert.equal(cleared.body.source, 'selected')
    assert.deepEqual(cleared.body.route, { provider: 'fast-p', model: 'fast-m' })
    stored = JSON.parse(fs.readFileSync(path.join(app.dataDir, 'state.json'), 'utf8'))
    assert.equal(stored.summaryThinkLevel, null)

    const bad = await app.call('/settings', { method: 'POST', body: { thinkLevel: 3 } })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.code, 'bad_think_level')
  } finally {
    app.dispose()
  }
})

async function runThinkCase(options) {
  const captures = []
  const app = boot({
    llm: makeLlm(captures),
    readmeCache: readmeCache({
      'octo/demo': readmeEntry('README 中的项目介绍，说明这是一个演示项目并解释它的用途。'),
    }),
  })
  const stub = stubFetch()
  try {
    if (options.savedRoute) {
      const saved = await app.call('/settings', { method: 'POST', body: options.savedRoute })
      assert.equal(saved.status, 200)
    }
    if (options.think !== undefined) {
      const saved = await app.call('/settings', { method: 'POST', body: { thinkLevel: options.think } })
      assert.equal(saved.status, 200)
      assert.equal(saved.body.thinkLevel, options.think)
    }
    const first = await app.call('/feed?since=daily&lang=zh')
    assert.equal(first.status, 200)
    const done = await until(async () => {
      const poll = await app.call('/feed?since=daily&lang=zh')
      return poll.body && poll.body.enrich && poll.body.enrich.state === 'done' ? poll : null
    })
    assert.ok(done, 'the background enrichment job did not finish')
    assert.ok(captures.length >= 1, 'the summary model was never called')
    assert.equal(captures[0].config.provider, options.provider || 'default-p')
    assert.equal(captures[0].controls.reasoningEffort, options.expected)
  } finally {
    stub.restore()
    app.dispose()
  }
}

test('Think level is applied to summary calls and unsupported levels fall back to the lowest', { timeout: 15000 }, async () => {
  await runThinkCase({ expected: 'off' })
  await runThinkCase({ think: 'low', expected: 'low' })
  await runThinkCase({ think: 'high', expected: 'high' })
  await runThinkCase({ think: 'max', expected: 'max' })
  await runThinkCase({ think: 'bogus', expected: 'off' })
  await runThinkCase({
    savedRoute: { provider: 'fast-p', model: 'fast-m' },
    think: 'high',
    provider: 'fast-p',
    expected: undefined,
  })
})
