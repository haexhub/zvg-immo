// A queue for runs that each cover a set of countries: runs with disjoint sets
// may share the time, up to a limit. Used by enrich, whose runs must neither
// abort each other nor crawl one country twice at once.

import { migrationFailure, untilMigrated } from './exclusive-task'

/** null = every country. */
export type Scope = readonly string[] | null

interface Entry {
  scope: Scope
  started: boolean
  start: () => void
}

export function createScopedQueue(task: string, readLimit: () => Promise<number>) {
  /** Running and waiting runs, in the order they arrived. */
  const entries: Entry[] = []

  const overlaps = (a: Scope, b: Scope) => a === null || b === null || a.some((country) => b.includes(country))

  async function startNext(): Promise<void> {
    // The limit is stored in the database, so a changed setting applies from
    // the next run that arrives or ends. Unreadable means one run at a time.
    const limit = await untilMigrated().then(readLimit).catch(() => 1)
    let running = entries.filter((entry) => entry.started).length
    for (const [index, entry] of entries.entries()) {
      if (running >= limit) return
      // Waiting runs count too: a later one must not overtake them, or a run
      // for every country would never get its turn.
      if (entry.started || entries.slice(0, index).some((ahead) => overlaps(ahead.scope, entry.scope))) continue
      entry.started = true
      running++
      entry.start()
    }
  }

  return {
    /** Whether a run is open, running or waiting. */
    isActive: () => entries.length > 0,
    /** Registers the run before returning, so isActive() sees it at once. */
    async run<T>(scope: Scope, operation: () => Promise<T>): Promise<T> {
      let entry!: Entry
      const turn = new Promise<void>((start) => {
        entry = { scope, started: false, start }
      })
      entries.push(entry)
      try {
        void startNext()
        await turn
        // Fails the run when the migrations did.
        await untilMigrated().catch((err: unknown) => { throw migrationFailure(task, err) })
        return await operation()
      } finally {
        entries.splice(entries.indexOf(entry), 1)
        if (entries.length > 0) void startNext()
      }
    },
  }
}
