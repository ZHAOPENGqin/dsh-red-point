/** Host-side validation and ordering for the client's taskbar count reports. */

/** Highest count accepted from a page. */
export const MAX_COUNT = 99

/**
 * Validate one reported state.
 * @param {unknown} value - Parsed JSON body.
 * @returns {{ count: number, startedAt: number, seq: number } | undefined}
 */
export function parseState(value) {
  if (typeof value !== 'object' || value === null) return undefined
  const { count, startedAt, seq } = value
  if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT) return undefined
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return undefined
  if (!Number.isInteger(seq) || seq < 0) return undefined
  return { count, startedAt, seq }
}

/**
 * Order reports by page start time, then by the page's own sequence.
 * @param {{ startedAt: number, seq: number }} next
 * @param {{ startedAt: number, seq: number }} current
 * @returns {boolean} true when `next` must replace `current`.
 */
export function isNewerState(next, current) {
  if (next.startedAt !== current.startedAt) return next.startedAt > current.startedAt
  return next.seq > current.seq
}

/**
 * Build the authenticated route handler for the shared `/api` channel.
 * @param {{ enabled: boolean, setCount(count: number): void }} badge
 * @returns {{ fetch(request: Request): Promise<Response> }}
 */
export function createStateHandler(badge) {
  let latest = { startedAt: -Infinity, seq: -1 }
  return {
    async fetch(request) {
      const body = await request.json().catch(() => undefined)
      const state = parseState(body)
      if (state === undefined) return new Response('invalid state', { status: 400 })
      if (!isNewerState(state, latest)) {
        return Response.json({ ok: true, applied: badge.enabled, ignored: true })
      }
      latest = state
      badge.setCount(state.count)
      return Response.json({ ok: true, applied: badge.enabled })
    },
  }
}