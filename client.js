/** Browser half: count Sessions that need attention (finished or awaiting an answer). */
window.__ModuleLoader__.load({
  id: 'dsh-red-point',
  factory(require) {
    return {
      // 0.3.x Cordis enforces injection for nested service properties too:
      // `uiSession.sessionStatus` is its own service and must be declared.
      inject: ['uiSession', 'uiSession.sessionStatus', 'sessions'],
      async apply(ctx) {
        const { createUnreadStore, isWatched } = await require.async('./client.store.js')
        const store = createUnreadStore()
        const status = ctx.uiSession.sessionStatus
        const sessions = ctx.sessions.list
        let archived = new Set()
        let previous = status.getSnapshot()
        let lastSent = -1
        let sequence = 0
        let debounce
        let heartbeat
        let disposed = false
        const pageId = globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2)
        const startedAt = Date.now()

        const isVisible = () => document.visibilityState === 'visible'
        const isFocused = () => document.hasFocus()

        function mainId() {
          // 0.2.2-rc.5 SessionListState has no `current`; the main view is the
          // Session whose local mainView retain count is positive.
          const snapshot = sessions.getSnapshot()
          for (const [id, row] of Object.entries(snapshot.byId ?? {})) {
            if ((row?.retainedBy?.mainView ?? 0) > 0) return id
          }
          return undefined
        }

        function eligible(id) {
          const row = sessions.getSnapshot().byId[id]
          if (row === undefined || row.origin === 'subagent' || row.blank === true) return false
          return !archived.has(id)
        }

        function watching(id) {
          return isWatched({
            sessionId: id,
            mainSessionId: mainId(),
            visible: isVisible(),
            focused: isFocused(),
          })
        }

        function send(count, keepalive = false) {
          if (disposed) return
          const body = JSON.stringify({ count, pageId, startedAt, seq: ++sequence })
          fetch('api/red-point.state', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
            keepalive,
          }).then((response) => {
            if (!response.ok) lastSent = -1
          }).catch(() => {
            lastSent = -1
          })
        }

        function sync(force = false) {
          const count = store.count()
          if (!force && count === lastSent) return
          lastSent = count
          send(count)
        }

        function scheduleSync() {
          if (debounce !== undefined) clearTimeout(debounce)
          debounce = setTimeout(() => {
            debounce = undefined
            sync()
          }, 200)
        }

        function prune() {
          let changed = false
          for (const id of store.ids()) {
            if (!eligible(id) && store.clear(id)) changed = true
          }
          const main = mainId()
          if (main !== undefined && watching(main) && store.clear(main)) changed = true
          if (changed) scheduleSync()
        }

        function updateCompletion(id, current, before, watched) {
          if (current.running === true) return store.clear(id, 'completion')
          const completed = (before?.running === true && current.running === false)
            || (current.completionUnread === true && before?.completionUnread !== true)
          return completed && !watched ? store.mark(id, 'completion') : false
        }

        function updateAttention(id, current, watched) {
          if (current.pendingInteraction === undefined) return store.clear(id, 'attention')
          if (watched) return store.clear(id, 'attention')
          return store.mark(id, 'attention')
        }

        function applyStatus(id, current, before, watched) {
          const completion = updateCompletion(id, current, before, watched)
          const attention = updateAttention(id, current, watched)
          return completion || attention
        }

        function onStatus() {
          const next = status.getSnapshot()
          const main = mainId()
          const visible = isVisible()
          const focused = isFocused()
          let changed = false
          for (const [id, current] of next) {
            if (!eligible(id)) continue
            const watched = isWatched({ sessionId: id, mainSessionId: main, visible, focused })
            if (applyStatus(id, current, previous.get(id), watched)) changed = true
          }
          previous = next
          if (changed) scheduleSync()
        }

        /** Mark approvals/questions that are waiting while the window is not watched. */
        function markPendingAttention() {
          const next = status.getSnapshot()
          const main = mainId()
          const visible = isVisible()
          const focused = isFocused()
          let changed = false
          for (const [id, current] of next) {
            if (!eligible(id) || current.pendingInteraction === undefined) continue
            const watched = isWatched({ sessionId: id, mainSessionId: main, visible, focused })
            if (!watched && store.mark(id, 'attention')) changed = true
          }
          if (changed) scheduleSync()
        }

        function onVisibility() {
          if (document.visibilityState === 'visible') prune()
          else markPendingAttention()
        }

        function onPageHide() {
          lastSent = 0
          send(0, true)
        }

        ctx.effect(() => {
          const offStatus = status.subscribe(onStatus)
          const offSessions = sessions.subscribe(() => {
            prune()
            markPendingAttention()
          })
          window.addEventListener('focus', prune)
          window.addEventListener('blur', markPendingAttention)
          document.addEventListener('visibilitychange', onVisibility)
          window.addEventListener('pagehide', onPageHide)

          const seedMain = mainId()
          const seedVisible = isVisible()
          const seedFocused = isFocused()
          for (const [id, current] of status.getSnapshot()) {
            if (!eligible(id)) continue
            const watched = isWatched({
              sessionId: id,
              mainSessionId: seedMain,
              visible: seedVisible,
              focused: seedFocused,
            })
            if (watched) continue
            if (current.completionUnread === true) store.mark(id, 'completion')
            if (current.pendingInteraction !== undefined) store.mark(id, 'attention')
          }
          previous = status.getSnapshot()
          sync(true)

          heartbeat = setInterval(() => {
            if (store.count() > 0) {
              lastSent = store.count()
              send(store.count())
            }
          }, 30_000)

          return () => {
            disposed = true
            offStatus()
            offSessions()
            window.removeEventListener('focus', prune)
            window.removeEventListener('blur', markPendingAttention)
            document.removeEventListener('visibilitychange', onVisibility)
            window.removeEventListener('pagehide', onPageHide)
            if (debounce !== undefined) clearTimeout(debounce)
            if (heartbeat !== undefined) clearInterval(heartbeat)
          }
        }, 'red-point: client wiring')

        ctx.inject(['workspaces'], (scope) => {
          const source = scope.workspaces.list
          const update = () => {
            archived = new Set(source.getSnapshot().archivedSessionIds ?? [])
            prune()
            markPendingAttention()
          }
          const off = source.subscribe(update)
          update()
          return () => off()
        })
      },
    }
  },
})
