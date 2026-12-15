import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const chunkSource = readFileSync(new URL('../client.store.js', import.meta.url), 'utf8')
let definition
const chunkWindow = { __ModuleLoader__: { load: (value) => { definition = value } } }
vm.runInNewContext(chunkSource, { window: chunkWindow, console }, { filename: 'client.store.js' })
assert.equal(definition?.id, 'dsh-red-point')
assert.equal(definition?.chunk, 'client.store.js')
const { MAX_COUNT, createUnreadStore, isWatched } = definition.factory()

test('isWatched requires the main session, a visible page and window focus', () => {
  const base = { sessionId: 's1', mainSessionId: 's1', visible: true, focused: true }
  assert.equal(isWatched(base), true)
  assert.equal(isWatched({ ...base, sessionId: 's2' }), false)
  assert.equal(isWatched({ ...base, visible: false }), false)
  assert.equal(isWatched({ ...base, focused: false }), false)
})

test('mark, clear and count track completions', () => {
  const store = createUnreadStore()
  store.mark('a')
  store.mark('b')
  assert.equal(store.count(), 2)
  assert.equal(store.has('a'), true)
  assert.equal(store.clear('a'), true)
  assert.equal(store.clear('a'), false)
  assert.equal(store.has('a'), false)
  assert.equal(store.count(), 1)
})

test('duplicate mark keeps one entry', () => {
  const store = createUnreadStore()
  store.mark('a')
  store.mark('a')
  assert.equal(store.count(), 1)
})

test('count is capped at MAX_COUNT', () => {
  const store = createUnreadStore()
  for (let i = 0; i < MAX_COUNT + 3; i += 1) store.mark('s' + i)
  assert.equal(store.count(), MAX_COUNT)
})

test('ids returns the current completions', () => {
  const store = createUnreadStore()
  store.mark('a')
  store.mark('b')
  assert.deepEqual([...store.ids()].sort(), ['a', 'b'])
  store.clear('a')
  assert.deepEqual([...store.ids()], ['b'])
})

test('completion and attention on one Session count once', () => {
  const store = createUnreadStore()
  store.mark('a', 'completion')
  store.mark('a', 'attention')
  assert.equal(store.count(), 1)
  assert.equal(store.has('a', 'completion'), true)
  assert.equal(store.has('a', 'attention'), true)
  assert.equal(store.clear('a', 'attention'), true)
  assert.equal(store.has('a', 'completion'), true)
  assert.equal(store.count(), 1)
  assert.equal(store.clear('a', 'completion'), true)
  assert.equal(store.count(), 0)
})

test('clearing an absent reason leaves the Session marked', () => {
  const store = createUnreadStore()
  store.mark('a', 'completion')
  assert.equal(store.clear('a', 'attention'), false)
  assert.equal(store.count(), 1)
})

test('clearAll reports whether anything was cleared', () => {
  const store = createUnreadStore()
  assert.equal(store.clearAll(), false)
  store.mark('a')
  assert.equal(store.clearAll(), true)
  assert.equal(store.count(), 0)
})
