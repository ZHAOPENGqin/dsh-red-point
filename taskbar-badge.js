/** Own the Windows PowerShell helper that draws the taskbar overlay badge. */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HELPER_SCRIPT = fileURLToPath(new URL('./helper/taskbar-badge.ps1', import.meta.url))
const POWERSHELL = 'powershell.exe'
const RESTART_DELAY_MS = 5_000
const STABLE_RUN_MS = 10_000
const MAX_FAILURES = 3
const STDERR_LIMIT = 2_048

/**
 * Spawn and supervise the helper, sending it the latest unread count.
 * The helper is created only on Windows Electron and only after the first
 * non-zero count; it exits on `EXIT`, on stdin EOF, or after an idle clear.
 */
export class TaskbarBadge {
  /** Whether this host can draw a Windows taskbar overlay. */
  enabled

  #processName
  #spawnImpl
  #logger
  #reapplyMs
  #idleExitMs
  #maxCount
  #desired = 0
  #child
  #childErrored = false
  #spawnedAt = 0
  #failures = 0
  #disposed = false
  #reapplyTimer
  #idleTimer
  #restartTimer
  #stderr = ''

  /**
   * @param {{
   *   processName?: string,
   *   platform?: NodeJS.Platform,
   *   isElectron?: boolean,
   *   spawnImpl?: typeof spawn,
   *   logger?: { warn(message: string): void },
   *   reapplyMs?: number,
   *   idleExitMs?: number,
   *   maxCount?: number,
   * }} [options]
   */
  constructor({
    processName = 'DeepSeek Harness',
    platform = process.platform,
    isElectron = Boolean(process.versions.electron),
    spawnImpl = spawn,
    logger = console,
    reapplyMs = 3_000,
    idleExitMs = 30_000,
    maxCount = 99,
  } = {}) {
    this.#processName = processName
    this.#spawnImpl = spawnImpl
    this.#logger = logger
    this.#reapplyMs = reapplyMs
    this.#idleExitMs = idleExitMs
    this.#maxCount = maxCount
    this.enabled = platform === 'win32' && isElectron === true
  }

  /**
   * Apply one unread count; repeated values are harmless.
   * @param {number} count - Unread Session count.
   */
  setCount(count) {
    if (!this.enabled || this.#disposed) return
    const next = Math.max(0, Math.min(this.#maxCount, Math.trunc(count)))
    if (next === 0 && this.#desired === 0 && this.#child === undefined) return
    this.#desired = next

    if (next === 0) {
      this.#stopReapply()
      const existed = this.#child !== undefined
      this.#ensureChild()
      if (existed || this.#child !== undefined) this.#writeToChild(this.#child, 'CLEAR\n')
      this.#scheduleIdleExit()
      return
    }

    this.#clearIdleExit()
    const existed = this.#child !== undefined
    this.#ensureChild()
    if (existed) this.#writeToChild(this.#child, `SET ${next}\n`)
    this.#startReapply()
  }

  /**
   * Clear the badge and stop the helper without blocking plugin teardown.
   * @returns {Promise<void>} resolves immediately; the kill runs on a timer.
   */
  dispose() {
    if (this.#disposed) return Promise.resolve()
    this.#disposed = true
    this.#stopReapply()
    this.#clearIdleExit()
    if (this.#restartTimer !== undefined) {
      clearTimeout(this.#restartTimer)
      this.#restartTimer = undefined
    }
    const child = this.#child
    this.#child = undefined
    if (child !== undefined) {
      this.#writeToChild(child, 'CLEAR\n')
      this.#writeToChild(child, 'EXIT\n')
      setTimeout(() => {
        try { child.kill() } catch { /* already gone */ }
      }, 1_000)
    }
    return Promise.resolve()
  }

  #ensureChild() {
    if (this.#child !== undefined || this.#failures >= MAX_FAILURES || this.#disposed) return
    this.#spawnHelper()
  }

  #spawnHelper() {
    if (this.#disposed || this.#child !== undefined) return
    let child
    try {
      child = this.#spawnImpl(POWERSHELL, [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        HELPER_SCRIPT,
        '-ProcessName',
        this.#processName,
      ], {
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'pipe'],
      })
    } catch (error) {
      this.#fail(error)
      return
    }

    this.#child = child
    this.#childErrored = false
    this.#spawnedAt = Date.now()
    this.#stderr = ''
    child.on('error', (error) => {
      this.#childErrored = true
      if (this.#child === child) this.#child = undefined
      this.#fail(error)
    })
    child.stdin?.on?.('error', () => { /* the exit handler owns recovery */ })
    child.stderr?.on?.('data', (chunk) => {
      if (this.#stderr.length >= STDERR_LIMIT) return
      this.#stderr += String(chunk).slice(0, STDERR_LIMIT - this.#stderr.length)
    })
    child.on('exit', (code) => { this.#onExit(child, code) })
    if (this.#desired > 0) this.#writeToChild(child, `SET ${this.#desired}\n`)
  }

  #onExit(child, code) {
    if (this.#child !== child) return
    this.#child = undefined
    if (this.#disposed || this.#desired === 0) return
    if (!this.#childErrored) {
      if (code !== 0 || Date.now() - this.#spawnedAt < STABLE_RUN_MS) this.#failures += 1
      else this.#failures = 0
    }
    if (this.#failures >= MAX_FAILURES) {
      this.#logger.warn('red-point: taskbar helper disabled after repeated failures')
      return
    }
    this.#scheduleRestart()
  }

  #fail(error) {
    this.#failures += 1
    if (this.#failures === 1) {
      const detail = error instanceof Error ? error.message : String(error)
      const stderr = this.#stderr.trim()
      this.#logger.warn(`red-point: taskbar helper failed: ${detail}${stderr === '' ? '' : ` (${stderr})`}`)
    }
    if (!this.#disposed && this.#desired > 0 && this.#failures < MAX_FAILURES) this.#scheduleRestart()
  }

  #scheduleRestart() {
    if (this.#disposed || this.#restartTimer !== undefined) return
    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = undefined
      this.#spawnHelper()
    }, RESTART_DELAY_MS)
  }

  #startReapply() {
    if (this.#reapplyTimer !== undefined) return
    this.#reapplyTimer = setInterval(() => {
      if (this.#desired > 0) this.#writeToChild(this.#child, `SET ${this.#desired}\n`)
    }, this.#reapplyMs)
  }

  #stopReapply() {
    if (this.#reapplyTimer === undefined) return
    clearInterval(this.#reapplyTimer)
    this.#reapplyTimer = undefined
  }

  #scheduleIdleExit() {
    if (this.#idleTimer !== undefined) return
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = undefined
      if (this.#desired !== 0) return
      const child = this.#child
      this.#child = undefined
      if (child === undefined) return
      this.#writeToChild(child, 'CLEAR\n')
      this.#writeToChild(child, 'EXIT\n')
      setTimeout(() => {
        try { child.kill() } catch { /* already gone */ }
      }, 1_000)
    }, this.#idleExitMs)
  }

  #clearIdleExit() {
    if (this.#idleTimer === undefined) return
    clearTimeout(this.#idleTimer)
    this.#idleTimer = undefined
  }

  #writeToChild(child, line) {
    if (child === undefined) return
    try {
      child.stdin?.write(line)
    } catch {
      /* the child exit handler owns recovery */
    }
  }
}
