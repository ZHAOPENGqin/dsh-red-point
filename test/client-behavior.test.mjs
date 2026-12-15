import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const clientUrl = new URL('../client.js', import.meta.url)
const source = readFileSync(clientUrl, 'utf8')
const chunkSource = readFileSync(new URL('./client.store.js', clientUrl), 'utf8')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function observable(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    publish(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

function sessionRow(mainView = 0, extra = {}) {
  return { retainedBy: { mainView }, origin: 'user', blank: false, ...extra }
}

function listSnapshot({ byId }) {
  return { phase: 'ready', ids: Object.keys(byId), byId }
}

function pendingInteraction(sessionId = 's1', kind = 'approval') {
  return { key: `pending-${sessionId}`, kind, sessionId }
}

async function createClient({ status: initialStatus, sessions: initialSessions, archived = [], focused = true }) {
  const status = observable(initialStatus)
  const sessions = observable(initialSessions)
  const workspaces = observable({ archivedSessionIds: archived })
  const requests = []
  const windowListeners = new Map()
  const documentListeners = new Map()
  let focus = focused

  const add = (map) => (type, listener) => {
    if (!map.has(type)) map.set(type, new Set())
    map.get(type).add(listener)
  }
  const remove = (map) => (type, listener) => {
    map.get(type)?.delete(listener)
  }
  const document = {
    visibilityState: 'visible',
    hasFocus: () => focus,
    addEventListener: add(documentListeners),
    removeEventListener: remove(documentListeners),
  }
  let factory
  const window = {
    addEventListener: add(windowListeners),
    removeEventListener: remove(windowListeners),
    __ModuleLoader__: { load: (definition) => { factory = definition.factory } },
  }
  const fetch = async (url, options) => {
    requests.push({
      url,
      ...JSON.parse(options.body),
      keepalive: options.keepalive === true,
    })
    return { ok: true }
  }
  const sandbox = {
    window,
    document,
    fetch,
    console,
    crypto: { randomUUID: () => 'page-1' },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(typeof factory, 'function')

  const requireFn = () => { throw new Error('unexpected require') }
  requireFn.async = async (path) => {
    assert.equal(path, './client.store.js')
    let chunkDefinition
    const chunkWindow = { __ModuleLoader__: { load: (value) => { chunkDefinition = value } } }
    vm.runInNewContext(chunkSource, { window: chunkWindow, console }, { filename: 'client.store.js' })
    assert.equal(chunkDefinition?.chunk, 'client.store.js')
    return chunkDefinition.factory()
  }
  const instance = factory(requireFn)
  const cleanups = []
  const ctx = {
    uiSession: { sessionStatus: status },
    sessions: { list: sessions },
    effect(callback) {
      const cleanup = callback()
      cleanups.push(cleanup)
      return cleanup
    },
    inject(_deps, callback) {
      const cleanup = callback({ workspaces: { list: workspaces } })
      cleanups.push(cleanup)
      return cleanup
    },
  }
  await instance.apply(ctx)
  return {
    status,
    sessions,
    requests,
    setFocus(value) { focus = value },
    setVisible(value) { document.visibilityState = value ? 'visible' : 'hidden' },
    dispatchWindow(type) { for (const listener of [...(windowListeners.get(type) ?? [])]) listener() },
    dispatchDocument(type) { for (const listener of [...(documentListeners.get(type) ?? [])]) listener() },
    async dispose() {
      for (const cleanup of cleanups.reverse()) await cleanup?.()
    },
    last() { return requests.at(-1) },
  }
}

test('a focused current Session does not count its own completion', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: false, completionUnread: false }]]),
    sessions: listSnapshot({ current: 's1', byId: { s1: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.requests.length, 1)
  assert.equal(client.last().count, 0)
  client.status.publish(new Map([['s1', { running: true, completionUnread: false }]]))
  client.status.publish(new Map([['s1', { running: false, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.requests.length, 1)
  await client.dispose()
})

test('a background Session completion increments the count and opening clears it', async () => {
  const client = await createClient({
    status: new Map([
      ['s1', { running: true, completionUnread: false }],
      ['s2', { running: false, completionUnread: false }],
    ]),
    sessions: listSnapshot({ current: 's2', byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([
    ['s1', { running: false, completionUnread: false }],
    ['s2', { running: false, completionUnread: false }],
  ]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.sessions.publish(listSnapshot({ current: 's1', byId: { s1: sessionRow(1), s2: sessionRow(0) } }))
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('the current Session finishing while unfocused counts, and focus clears it', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: false, completionUnread: false }]]),
    sessions: listSnapshot({ current: 's1', byId: { s1: sessionRow(1) } }),
    focused: false,
  })
  client.status.publish(new Map([['s1', { running: true, completionUnread: false }]]))
  client.status.publish(new Map([['s1', { running: false, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.setFocus(true)
  client.dispatchWindow('focus')
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('a pending approval in a background Session counts as attention', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: true, completionUnread: false }]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([[
    's1',
    { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
  ]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('a pending approval in the watched Session counts after blur and clears on focus', async () => {
  const client = await createClient({
    status: new Map([[
      's1',
      { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
    ]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.last().count, 0)
  client.setFocus(false)
  client.dispatchWindow('blur')
  await delay(250)
  assert.equal(client.last().count, 1)
  client.setFocus(true)
  client.dispatchWindow('focus')
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('hiding the page marks a pending approval and showing it clears the watched Session', async () => {
  const client = await createClient({
    status: new Map([[
      's1',
      { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
    ]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.last().count, 0)
  client.setVisible(false)
  client.dispatchDocument('visibilitychange')
  await delay(250)
  assert.equal(client.last().count, 1)
  client.setVisible(true)
  client.dispatchDocument('visibilitychange')
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('resolving a pending approval clears attention', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: true, completionUnread: false }]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([[
    's1',
    { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
  ]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.status.publish(new Map([['s1', { running: true, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('a pending approval is marked when its Session row arrives after the status', async () => {
  const client = await createClient({
    status: new Map([[
      's1',
      { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
    ]]),
    sessions: listSnapshot({ byId: { s2: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.last().count, 0)
  client.sessions.publish(listSnapshot({ byId: { s1: sessionRow(0), s2: sessionRow(1) } }))
  await delay(250)
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('a pending approval present at startup seeds the count', async () => {
  const client = await createClient({
    status: new Map([[
      's1',
      { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
    ]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('a turn that ends after an approval still counts its completion', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: true, completionUnread: false }]]),
    sessions: listSnapshot({ byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([[
    's1',
    { running: true, completionUnread: false, pendingInteraction: pendingInteraction('s1') },
  ]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.status.publish(new Map([['s1', { running: false, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('a resumed Session clears its unread mark', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: true, completionUnread: false }]]),
    sessions: listSnapshot({ current: 's2', byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([['s1', { running: false, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.status.publish(new Map([['s1', { running: true, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('subagent and archived Sessions are ignored', async () => {
  const client = await createClient({
    status: new Map([
      ['s1', { running: true, completionUnread: false }],
      ['s2', { running: true, completionUnread: false }],
      ['s3', { running: true, completionUnread: false }],
    ]),
    sessions: listSnapshot({
      current: 's1',
      byId: {
        s1: sessionRow(1),
        s2: sessionRow(0, { origin: 'subagent' }),
        s3: sessionRow(0),
      },
    }),
    archived: ['s3'],
    focused: true,
  })
  client.status.publish(new Map([
    ['s1', { running: false, completionUnread: false }],
    ['s2', { running: false, completionUnread: false }],
    ['s3', { running: false, completionUnread: false }],
  ]))
  await delay(250)
  assert.equal(client.last().count, 0)
  await client.dispose()
})

test('existing stock unread states seed the first report', async () => {
  const client = await createClient({
    status: new Map([
      ['s1', { running: false, completionUnread: true }],
      ['s2', { running: false, completionUnread: false }],
    ]),
    sessions: listSnapshot({ current: 's2', byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('two completions inside the debounce window produce one count of 2', async () => {
  const client = await createClient({
    status: new Map([
      ['s1', { running: true, completionUnread: false }],
      ['s2', { running: true, completionUnread: false }],
      ['s3', { running: false, completionUnread: false }],
    ]),
    sessions: listSnapshot({
      byId: { s1: sessionRow(0), s2: sessionRow(0), s3: sessionRow(1) },
    }),
    focused: true,
  })
  client.status.publish(new Map([
    ['s1', { running: false, completionUnread: false }],
    ['s2', { running: false, completionUnread: false }],
    ['s3', { running: false, completionUnread: false }],
  ]))
  await delay(250)
  assert.equal(client.last().count, 2)
  assert.equal(client.requests.filter((request) => request.count === 2).length, 1)
  client.sessions.publish(listSnapshot({
    byId: { s1: sessionRow(1), s2: sessionRow(0), s3: sessionRow(0) },
  }))
  await delay(250)
  assert.equal(client.last().count, 1)
  await client.dispose()
})

test('pagehide clears the taskbar count with keepalive', async () => {
  const client = await createClient({
    status: new Map([['s1', { running: true, completionUnread: false }]]),
    sessions: listSnapshot({ current: 's2', byId: { s1: sessionRow(0), s2: sessionRow(1) } }),
    focused: true,
  })
  client.status.publish(new Map([['s1', { running: false, completionUnread: false }]]))
  await delay(250)
  assert.equal(client.last().count, 1)
  client.dispatchWindow('pagehide')
  assert.equal(client.last().count, 0)
  assert.equal(client.last().keepalive, true)
  await client.dispose()
})