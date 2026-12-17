// Offline bundle smoke tests: the panel stays usable after a disable/re-enable
// cycle, both locales cover every label, and the new model picker labels exist.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

function loadInto(sandbox, loads) {
  sandbox.window.__ModuleLoader__.load = (definition) => {
    loads.push(definition)
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  vm.runInContext(source, sandbox)
  return loads[loads.length - 1]
}

function fakeReact() {
  const empty = () => null
  return {
    createElement: () => null,
    useState: (initial) => [initial, empty],
    useEffect: empty,
    useMemo: (fn) => fn(),
    useRef: (initial) => ({ current: initial }),
    useCallback: (fn) => fn,
    useLayoutEffect: empty,
    Fragment: 'Fragment',
  }
}

test('client bundle evaluates twice in one realm without top-level declarations', () => {
  const loads = []
  const sandbox = {
    window: { __ModuleLoader__: { load() {} } },
    console,
    setTimeout,
    clearTimeout,
  }
  const definition = loadInto(sandbox, loads)
  assert.equal(loads.length, 2)
  assert.equal(definition.id, 'dsh-github-trending-masonry')
  const plugin = definition.factory((name) => {
    if (name === 'react') return fakeReact()
    throw new Error('unexpected require: ' + name)
  })
  assert.deepEqual(Array.from(plugin.inject), ['slots'])

  const registered = []
  const ctx = {
    get() {
      return null
    },
    slots: {
      inject(_name, fn) {
        fn()
      },
      register(definition) {
        registered.push(definition)
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  assert.deepEqual(registered.map((entry) => entry.name), ['sidebar.panellist', 'main'])
})

test('Chinese and English dictionaries have the same keys, including model picker labels', () => {
  const loads = []
  const sandbox = {
    window: { __ModuleLoader__: { load() {} } },
    console,
    setTimeout,
    clearTimeout,
  }
  const definition = loadInto(sandbox, loads)
  const plugin = definition.factory((name) => {
    if (name === 'react') return fakeReact()
    throw new Error('unexpected require: ' + name)
  })
  const zh = Object.keys(plugin.dictionaries.zh).sort()
  const en = Object.keys(plugin.dictionaries.en).sort()
  assert.deepEqual(zh, en)
  for (const key of [
    'model.section',
    'model.followDefault',
    'model.loading',
    'model.loadFailed',
    'model.saveFailed',
    'model.reasoning',
    'model.nonReasoning',
    'think.label',
    'think.unavailable',
    'think.saveFailed',
  ]) {
    assert.ok(plugin.dictionaries.zh[key], 'missing zh label: ' + key)
    assert.ok(plugin.dictionaries.en[key], 'missing en label: ' + key)
  }
})
