import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { TaskbarBadge } from '../taskbar-badge.js'

function harness(options = {}) {
  const writes = []
  const calls = []
  const children = []
  const spawnImpl = (exe, args, spawnOptions) => {
    calls.push({ exe, args, spawnOptions })
    const child = new EventEmitter()
    child.stdin = { write: (chunk) => { writes.push(chunk); return true }, end: () => {} }
    child.stderr = new EventEmitter()
    child.kill = () => { child.killed = true }
    child.exitCode = null
    children.push(child)
    return child
  }
  const badge = new TaskbarBadge({
    platform: 'win32',
    isElectron: true,
    spawnImpl,
    logger: { warn: () => {}, debug: () => {} },
    ...options,
  })
  return { badge, writes, calls, children }
}

test('disabled outside Windows Electron and never spawns', () => {
  const { badge, calls } = harness({ platform: 'linux' })
  assert.equal(badge.enabled, false)
  badge.setCount(3)
  assert.equal(calls.length, 0)
})

test('setCount spawns once, sends SET and reapplies on the interval', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { badge, writes, calls } = harness()
  badge.setCount(3)
  assert.equal(calls.length, 1)
  assert.deepEqual(writes, ['SET 3\n'])
  t.mock.timers.tick(3000)
  assert.deepEqual(writes, ['SET 3\n', 'SET 3\n'])
  badge.setCount(5)
  assert.deepEqual(writes, ['SET 3\n', 'SET 3\n', 'SET 5\n'])
  assert.equal(calls.length, 1)
  badge.dispose()
})

test('zero clears, idle exit sends EXIT and kills the helper', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { badge, writes, children } = harness()
  badge.setCount(2)
  badge.setCount(0)
  assert.equal(writes.at(-1), 'CLEAR\n')
  t.mock.timers.tick(30_000)
  assert.equal(writes.at(-2), 'CLEAR\n')
  assert.equal(writes.at(-1), 'EXIT\n')
  t.mock.timers.tick(1_000)
  assert.equal(children[0].killed, true)
})

test('an abnormal exit respawns the helper and the third failure stops it', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const warnings = []
  const { badge, calls, children } = harness({
    logger: { warn: (message) => warnings.push(message), debug: () => {} },
  })
  badge.setCount(3)
  assert.equal(calls.length, 1)

  children[0].emit('exit', 1)
  t.mock.timers.tick(5_000)
  assert.equal(calls.length, 2)

  children[1].emit('exit', 1)
  t.mock.timers.tick(5_000)
  assert.equal(calls.length, 3)

  children[2].emit('exit', 1)
  t.mock.timers.tick(5_000)
  assert.equal(calls.length, 3)
  assert.ok(warnings.length >= 1)
  badge.dispose()
})

test('dispose is idempotent and always clears', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { badge, writes, children } = harness()
  badge.setCount(4)
  await badge.dispose()
  await badge.dispose()
  assert.ok(writes.includes('CLEAR\n'))
  assert.ok(writes.includes('EXIT\n'))
  t.mock.timers.tick(1_000)
  assert.equal(children[0].killed, true)
})