import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_COUNT, createStateHandler, isNewerState, parseState } from '../state-protocol.js'

test('parseState accepts only a bounded integer count and a monotonic envelope', () => {
  assert.deepEqual(parseState({ count: 3, startedAt: 100, seq: 1 }), { count: 3, startedAt: 100, seq: 1 })
  assert.equal(parseState({ count: -1, startedAt: 100, seq: 1 }), undefined)
  assert.equal(parseState({ count: MAX_COUNT + 1, startedAt: 100, seq: 1 }), undefined)
  assert.equal(parseState({ count: 1.5, startedAt: 100, seq: 1 }), undefined)
  assert.equal(parseState({ count: 1, startedAt: Number.NaN, seq: 1 }), undefined)
  assert.equal(parseState({ count: 1, startedAt: 100, seq: -1 }), undefined)
  assert.equal(parseState({ count: 1, startedAt: 100, seq: 1.5 }), undefined)
  assert.equal(parseState(null), undefined)
})

test('isNewerState orders by start time then sequence', () => {
  const base = { startedAt: 100, seq: 5 }
  assert.equal(isNewerState({ startedAt: 101, seq: 0 }, base), true)
  assert.equal(isNewerState({ startedAt: 100, seq: 6 }, base), true)
  assert.equal(isNewerState({ startedAt: 100, seq: 5 }, base), false)
  assert.equal(isNewerState({ startedAt: 99, seq: 99 }, base), false)
})

test('the route applies the newest state and ignores stale requests', async () => {
  const calls = []
  const badge = { enabled: true, setCount: (n) => calls.push(n) }
  const handler = createStateHandler(badge)
  const post = (body) => handler.fetch(new Request('http://local/api/red-point.state', {
    method: 'POST', body: JSON.stringify(body),
  }))
  assert.equal((await post({ count: 3, startedAt: 100, seq: 1 })).status, 200)
  assert.deepEqual(calls, [3])
  assert.equal((await post({ count: 1, startedAt: 99, seq: 9 })).status, 200)
  assert.deepEqual(calls, [3])
  assert.equal((await post({ count: 2, startedAt: 100, seq: 2 })).status, 200)
  assert.deepEqual(calls, [3, 2])
  assert.equal((await post({ count: 99 })).status, 400)
})
