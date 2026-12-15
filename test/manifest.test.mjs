import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = new URL('..', import.meta.url)
const read = (name) => readFileSync(new URL(name, base), 'utf8')

test('package declares the bundle, client entry and display resources', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'dsh-red-point')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-api-session-controller',
    '@deepseek-ai/dsh-client-ui-session',
    '@deepseek-ai/dsh-client-ui-session-status',
    '@deepseek-ai/dsh-api-workspace-controller',
  ])
  assert.equal(pkg.engines.dsh, '^0.2.2-rc.3 || ^0.3.0-rc.2')
  // Task 1 creates only the bundle metadata; runtime files arrive in later tasks.
  for (const file of ['cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'README.md']) {
    assert.ok(existsSync(new URL(file, base)), file)
  }
  for (const file of ['taskbar-badge.js', 'state-protocol.js', 'client.store.js']) {
    assert.ok(pkg.files.includes(file), file)
  }
  assert.ok(pkg.files.includes('helper'))
})

test('the patch inserts the host row and locales carry display metadata', () => {
  const patch = read('cordis.patch.yml')
  assert.match(patch, /id:\s*dsh-red-point/)
  assert.match(patch, /name:\s*dsh-red-point/)
  for (const language of ['en', 'zh']) {
    const meta = JSON.parse(read(`locale/${language}.json`)).meta
    assert.ok(meta.title.length > 0)
    assert.ok(meta.description.length > 0)
  }
  const icon = read('icon.svg')
  assert.match(icon, /^<svg[\s>]/)
  assert.ok(statSync(new URL('icon.svg', base)).size < 256 * 1024)
})
