window.__ModuleLoader__.load({
  id: 'dsh-red-point',
  chunk: 'client.store.js',
  factory() {
    /** Highest count the taskbar badge and the client report in one value. */
    const MAX_COUNT = 99

    /**
     * Whether the user is looking at this Session right now.
     * @param {{ sessionId: string, mainSessionId: string | undefined, visible: boolean, focused: boolean }} input
     * @returns {boolean} true only for the main Session on a visible, focused page.
     */
    function isWatched({ sessionId, mainSessionId, visible, focused }) {
      return sessionId === mainSessionId && visible === true && focused === true
    }

    /**
     * Track Sessions that need the user's attention, one entry per Session.
     * Reasons are `completion` (a finished but unopened turn) and `attention`
     * (an approval/question waiting for an answer). A Session carrying both
     * reasons still counts once.
     * @returns {{
     *   mark(id: string, reason?: 'completion' | 'attention'): boolean,
     *   clear(id: string, reason?: 'completion' | 'attention'): boolean,
     *   clearAll(): boolean,
     *   has(id: string, reason?: 'completion' | 'attention'): boolean,
     *   ids(): string[],
     *   count(): number,
     * }}
     */
    function createUnreadStore() {
      const entries = new Map()
      return {
        /** Add one reason; returns true only when the Session gained it. */
        mark(id, reason = 'completion') {
          const reasons = entries.get(id)
          if (reasons === undefined) {
            entries.set(id, new Set([reason]))
            return true
          }
          if (reasons.has(reason)) return false
          reasons.add(reason)
          return true
        },
        /** Remove one reason, or every reason when omitted; reports a change. */
        clear(id, reason) {
          const reasons = entries.get(id)
          if (reasons === undefined) return false
          if (reason === undefined) {
            entries.delete(id)
            return true
          }
          if (!reasons.delete(reason)) return false
          if (reasons.size === 0) entries.delete(id)
          return true
        },
        /** Remove every Session and report whether anything was present. */
        clearAll() {
          if (entries.size === 0) return false
          entries.clear()
          return true
        },
        /** Whether one Session still needs attention, optionally for one reason. */
        has(id, reason) {
          const reasons = entries.get(id)
          if (reasons === undefined) return false
          return reason === undefined ? true : reasons.has(reason)
        },
        /** Snapshot of the ids that still need attention. */
        ids() {
          return [...entries.keys()]
        },
        /** Reported count of distinct Sessions, capped at {@link MAX_COUNT}. */
        count() {
          return Math.min(entries.size, MAX_COUNT)
        },
      }
    }

    return { MAX_COUNT, isWatched, createUnreadStore }
  },
})
