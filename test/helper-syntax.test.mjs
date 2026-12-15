import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../helper/taskbar-badge.ps1', import.meta.url))

test('the helper parses and exits cleanly on a protocol round-trip', { skip: process.platform !== 'win32' }, async () => {
  const child = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', script, '-ProcessName', 'DSH No Such Process',
  ], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
  child.stdin.write('SET 3\nCLEAR\nEXIT\n')
  child.stdin.end()
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('helper timeout')) }, 20_000)
    child.on('error', reject)
    child.on('exit', (value) => { clearTimeout(timer); resolve(value) })
  })
  assert.equal(code, 0)
})