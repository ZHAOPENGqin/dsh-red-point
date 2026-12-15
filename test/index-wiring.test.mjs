import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'

test('index registers the authenticated state route and disposes it', async () => {
  const routes = []
  let disposed = 0
  let cleanup
  const ctx = {
    logger: () => ({ warn() {}, debug() {} }),
    connection: {
      fetch: {
        register(route) {
          routes.push(route)
          return async () => { disposed += 1 }
        },
      },
    },
    effect(callback) {
      cleanup = callback()
      return cleanup
    },
  }

  apply(ctx)
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, '/api/red-point.state')
  assert.deepEqual(routes[0].methods, ['POST'])
  assert.equal(routes[0].requestBody, 'buffered')

  const response = await routes[0].fetch(new Request('http://local/api/red-point.state', {
    method: 'POST',
    body: JSON.stringify({ count: 2, startedAt: 1, seq: 1 }),
  }))
  assert.equal(response.status, 200)

  await cleanup()
  assert.equal(disposed, 1)
})
