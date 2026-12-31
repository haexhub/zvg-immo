// A queue for runs that each cover a set of countries: runs with disjoint sets
// may share the time, up to a limit. Used by enrich and reprocess, which must
// never work on one country twice at once.

import { TaskSupersededError, migrationFailure, throwIfTaskAborted, untilMigrated } from './exclusive-task'

/** null = every country. */
export type Scope = readonly string[] | null

interface Entry {
  scope: Scope
  controller: AbortController
  started: boolean
  start: () => void
}

/** Whether two runs share a country. */
export const overlaps = (a: Scope, b: Scope) => a === null || b === null || a.some((country) => b.includes(country))

export function createScopedQueue(task: string, readLimit: () => Promise<number>) {
  /** Running and waiting runs, in the order they arrived. */
  const entries: Entry[] = []

  async function startNext(): Promise<void> {
    // The limit is stored in the database, so a changed setting applies from
    // the next run that arrives or ends. Unreadable means one run at a time.
    const limit = await untilMigrated().then(readLimit).catch(() => 1)
    let running = entries.filter((entry) => entry.started).length
    for (const [index, entry] of entries.entries()) {
      if (running >= limit) return
      // Waiting runs count too: a later one must not overtake them, or a run
      // for every country would never get its turn.
      if (entry.started || entry.controller.signal.aborted) continue
      if (entries.slice(0, index).some((ahead) => overlaps(ahead.scope, entry.scope))) continue
      entry.started = true
      running++
      entry.start()
    }
  }

  return {
    /** Whether a run is open, running or waiting. */
    isActive: () => entries.length > 0,
    /**
     * Registers the run before returning, so isActive() sees it at once.
     * With `supersede` it aborts every run ahead that shares a country: a
     * waiting one leaves at once, an active one first cleans up.
     */
    async run<T>(scope: Scope, operation: (signal: AbortSignal) => Promise<T>, options: { supersede?: boolean } = {}): Promise<T> {
      if (options.supersede) {
        for (const ahead of entries) {
          if (overlaps(ahead.scope, scope)) ahead.controller.abort(new TaskSupersededError(task))
        }
      }
      const controller = new AbortController()
      let entry!: Entry
      const turn = new Promise<void>((start, leave) => {
        entry = { scope, controller, started: false, start }
        controller.signal.addEventListener('abort', () => {
          if (!entry.started) leave(controller.signal.reason)
        })
      })
      entries.push(entry)
      try {
        void startNext()
        await turn
        // Fails the run when the migrations did.
        await untilMigrated().catch((err: unknown) => { throw migrationFailure(task, err) })
        throwIfTaskAborted(controller.signal)
        const result = await operation(controller.signal)
        // A superseded run never reports success (see runExclusiveTask).
        throwIfTaskAborted(controller.signal)
        return result
      } finally {
        entries.splice(entries.indexOf(entry), 1)
        if (entries.length > 0) void startNext()
      }
    },
  }
}
