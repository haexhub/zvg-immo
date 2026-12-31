// Runs that stay in app_settings until they end. A restart (mostly a deploy)
// kills a run without ending it, so what outlives its process is unfinished
// work, to be queued again at boot.

import { randomUUID } from 'node:crypto'
import { readSetting, writeSetting } from './app-settings-store'
import { getPool } from './db'

// After this many boots in a row without progress the runs are given up: that
// is a crash loop.
const MAX_ATTEMPTS = 20
// Stored auctions that count as progress.
const PROGRESS_ITEMS = 50

interface Identity {
  id: string
  /** When the run was first requested; survives every restart. */
  startedAt: string
}

/** How far a run got, for runs that must not redo it (reprocess). */
export interface RunProgress {
  id: string
  /** When the run left the queue for the first time. */
  runStartedAt?: string
  /** Auctions it has asked the LLM about. */
  attempted?: number
}

export interface RunStore {
  patch: (id: string, fields: Omit<RunProgress, 'id'>) => Promise<void>
  noteItemStored: () => Promise<void>
}

interface Stored<R> {
  /** Boots that found pending runs since one of them last got somewhere. */
  attempts: number
  runs: R[]
}

export function createPendingRunStore<R extends Identity & RunProgress>(key: string, label: string) {
  // Runs of this process: they are active or queued, not interrupted.
  const owned = new Set<string>()
  let lastWrite: Promise<unknown> = Promise.resolve()
  let storedItems = 0

  async function read(): Promise<Stored<R>> {
    const db = getPool()
    const value = db ? (await readSetting(db, key))?.value as Partial<Stored<R>> | undefined : undefined
    return { attempts: value?.attempts ?? 0, runs: value?.runs ?? [] }
  }

  /** Read-modify-write, one at a time. Best-effort: without the entry a run
   *  still works, it just cannot be resumed. */
  function update(change: (stored: Stored<R>) => Stored<R>): Promise<void> {
    const next = lastWrite.then(async () => {
      const db = getPool()
      if (db) await writeSetting(db, key, change(await read()))
    }).catch((err: unknown) => {
      console.warn(`[${label}] write failed: ${(err as Error).message}`)
    })
    lastWrite = next
    return next
  }

  return {
    /** Stores a new run; `keep` says which of the stored ones it leaves there. */
    async add(fields: Omit<R, keyof Identity>, keep: (other: R) => boolean = () => true): Promise<R> {
      const run = { id: randomUUID(), startedAt: new Date().toISOString(), ...fields } as R
      owned.add(run.id)
      await update(({ attempts, runs }) => ({ attempts, runs: [...runs.filter(keep), run] }))
      return run
    },

    patch(id: string, fields: Omit<RunProgress, 'id'>): Promise<void> {
      return update(({ attempts, runs }) => ({ attempts, runs: runs.map((run) => run.id === id ? { ...run, ...fields } : run) }))
    },

    /** Forgets runs that something else replaced. */
    drop(gone: (run: R) => boolean): Promise<void> {
      return update(({ attempts, runs }) => ({ attempts, runs: runs.filter((run) => !gone(run)) }))
    },

    async remove(id: string): Promise<void> {
      owned.delete(id)
      // A run that ends is progress too: it need not have stored any item.
      await update(({ runs }) => ({ attempts: 0, runs: runs.filter((run) => run.id !== id) }))
    },

    /** Called per stored auction. Enough of them mean the runs get somewhere,
     *  so the give-up count starts again. */
    async noteItemStored(): Promise<void> {
      if (++storedItems !== PROGRESS_ITEMS) return
      await update(({ runs }) => ({ attempts: 0, runs }))
    },

    /** Counts this boot. Returns how many boots before it brought no progress,
     *  or null when there is nothing to resume. */
    async countBoot(): Promise<number | null> {
      const { attempts, runs } = await read()
      if (runs.length === 0) return null
      if (attempts >= MAX_ATTEMPTS) {
        console.warn(`[${label}] ${attempts} restarts without progress — giving up ${runs.length} run(s)`)
        await update(() => ({ attempts: 0, runs: [] }))
        return null
      }
      await update((stored) => ({ ...stored, attempts: stored.attempts + 1 }))
      return attempts
    },

    /** The runs a restart cut off, oldest first. Claims them for this process. */
    async takeInterrupted(): Promise<R[]> {
      const runs = (await read()).runs.filter((run) => !owned.has(run.id))
      for (const run of runs) owned.add(run.id)
      return runs
    },
  }
}
