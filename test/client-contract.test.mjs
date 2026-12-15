import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const chunkUrl = new URL('../client.store.js', import.meta.url)
const source = readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

test('client entry loads a valid package-local chunk', () => {
  assert.match(source, /__ModuleLoader__\.load\(/)
  assert.match(source, /id:\s*'dsh-red-point'/)
  const request = source.match(/async\('(\.[^']+)'\)/)
  assert.ok(request, 'require.async specifier')
  assert.match(request[1], /^\.\/client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/)
  assert.equal(request[1], './client.store.js')
  assert.ok(existsSync(chunkUrl), 'client.store.js exists')

  const chunk = readFileSync(chunkUrl, 'utf8')
  assert.match(chunk, /__ModuleLoader__\.load\(/)
  assert.match(chunk, /id:\s*'dsh-red-point'/)
  assert.match(chunk, /chunk:\s*'client\.store\.js'/)
  assert.match(chunk, /factory\(/)
  assert.match(chunk, /return \{ MAX_COUNT, isWatched, createUnreadStore \}/)
  assert.match(source, /inject:\s*\['uiSession',\s*'uiSession\.sessionStatus',\s*'sessions'\]/)
})

test('client reports the count and adds no in-app UI', () => {
  assert.match(source, /api\/red-point\.state/)
  assert.ok(!source.includes('ctx.slots'))
  assert.ok(!source.includes("require('react')"))
  assert.ok(!source.includes('sidebar.'))
})
