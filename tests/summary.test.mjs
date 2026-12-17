// The card summary needs only a short intro + bullets: keep the prompt and
// output budget tight, and skip model calls whose board deadline has passed.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createSummarizer } from '../lib/summarize.js'

function stubLlm(captures) {
  return {
    async prepareCall(config) {
      const capture = { config, options: null }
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

test('summarizer shortens the prompt and output budget by default and honors overrides', async () => {
  const captures = []
  const ctx = { get: (name) => (name === 'llm' ? stubLlm(captures) : undefined) }
  const input = {
    fullName: 'acme/demo',
    description: 'Demo project.',
    language: 'TypeScript',
    readme: 'q'.repeat(5000),
    lang: 'zh',
  }

  const first = await createSummarizer(ctx, { provider: 'test-provider', model: 'test-model' }).summarize(input)
  assert.ok(first)
  assert.equal(captures[0].config.maxTokens, 800)
  const defaultPrompt = captures[0].options.messages[0].content[0].text
  assert.equal(/q+/.exec(defaultPrompt)?.[0]?.length, 3000)

  const second = await createSummarizer(ctx, {
    provider: 'test-provider',
    model: 'test-model',
    maxTokens: 600,
    maxInputChars: 1200,
  }).summarize(input)
  assert.ok(second)
  assert.equal(captures[1].config.maxTokens, 600)
  const shortPrompt = captures[1].options.messages[0].content[0].text
  assert.equal(/q+/.exec(shortPrompt)?.[0]?.length, 1200)
})

test('summarizer does not start a model call after the board deadline', async () => {
  const captures = []
  const ctx = { get: (name) => (name === 'llm' ? stubLlm(captures) : undefined) }
  const summarizer = createSummarizer(ctx, { provider: 'test-provider', model: 'test-model' })
  const result = await summarizer.summarize({
    fullName: 'acme/demo',
    description: 'Demo project.',
    language: 'TypeScript',
    readme: 'A README long enough to summarize for the deadline regression test.',
    lang: 'zh',
    deadlineAt: Date.now() - 1,
  })
  assert.equal(result, null)
  assert.equal(captures.length, 0)
  assert.equal(summarizer.health().skipped, 1)
})
