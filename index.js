/** Host half: authenticated count route plus the Windows taskbar helper. */
import { createStateHandler } from './state-protocol.js'
import { TaskbarBadge } from './taskbar-badge.js'

export const inject = ['connection']

/**
 * Register the exact POST route and own the helper for this plugin lifetime.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  const badge = new TaskbarBadge({ logger: ctx.logger('red-point') })
  const handler = createStateHandler(badge)

  ctx.effect(() => {
    const disposeRoute = ctx.connection.fetch.register({
      path: '/api/red-point.state',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handler.fetch,
    })
    return async () => {
      await disposeRoute()
      await badge.dispose()
    }
  }, 'red-point: state route')
}
