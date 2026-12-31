// Every enrich run, scheduled or manual, and each follow-up of a country run
// stays in app_settings until it ends. A restart (mostly a deploy) kills it
// without ending it, so what outlives its process is unfinished work: the boot
// plugin queues it again. What a run already stored per auction is not repeated
// (enrich-work-selection.ts).

import { randomUUID } from 'node:crypto'
import { readSetting, writeSetting } from './app-settings-store'
import { getPool } from './db'
import type { EnrichOptions } from './tasks/enrich-worker'

const KEY = 'enrich_pending_runs'
const MINUTE = 60_000
// Deploys come in series, so a run is resumed often. The wait grows while
// restarts bring no progress, and after this many such boots in a row it is
// given up: that is a crash loop, which would keep crawling the portals.
const MAX_DELAY_MS = 10 * MINUTE
const MAX_ATTEMPTS = 20
// Stored auctions that count as progress.
const PROGRESS_ITEMS = 50

export interface PendingRun {
  id: string
  /** When the run was first requested; survives every restart. */
  startedAt: string
  options: EnrichOptions
  /** Set for a follow-up of a finished country enrich (enrich-follow-ups.ts). */
  followUp?: 'extraction' | 'location'
}

interface Stored {
  /** Boots that found pending runs since one of them last got somewhere. */
  attempts: number
  runs: PendingRun[]
}

// Runs of this process: they are active or queued, not interrupted.
const owned = new Set<string>()
let lastWrite: Promise<unknown> = Promise.resolve()
let storedItems = 0

async function read(): Promise<Stored> {
  const db = getPool()
  const value = db ? (await readSetting(db, KEY))?.value as Partial<Stored> | undefined : undefined
  return { attempts: value?.attempts ?? 0, runs: value?.runs ?? [] }
}

/** Read-modify-write, one at a time. Best-effort: without the entry a run
 *  still works, it just cannot be resumed. */
function update(change: (stored: Stored) => Stored): Promise<void> {
  const next = lastWrite.then(async () => {
    const db = getPool()
    if (db) await writeSetting(db, KEY, change(await read()))
  }).catch((err: unknown) => {
    console.warn(`[enrich-resume] write failed: ${(err as Error).message}`)
  })
  lastWrite = next
  return next
}

/** Stores a new run. There is one scheduled/boot run at a time and it covers
 *  every country, so a new one replaces an interrupted one. */
export async function addPendingRun(options: EnrichOptions, followUp?: PendingRun['followUp']): Promise<PendingRun> {
  const run: PendingRun = { id: randomUUID(), startedAt: new Date().toISOString(), options, followUp }
  owned.add(run.id)
  await update(({ attempts, runs }) => ({
    attempts,
    runs: [...runs.filter((other) => options.trigger === 'manual' || other.options.trigger === 'manual'), run],
  }))
  return run
}

export async function removePendingRun(id: string): Promise<void> {
  owned.delete(id)
  await update(({ attempts, runs }) => {
    const left = runs.filter((run) => run.id !== id)
    return { attempts: left.length > 0 ? attempts : 0, runs: left }
  })
}

/** Called per stored auction. Enough of them mean the runs get somewhere, so
 *  the next restart need not wait and the give-up count starts again. */
export async function noteEnrichItemStored(): Promise<void> {
  if (++storedItems !== PROGRESS_ITEMS) return
  await update(({ runs }) => ({ attempts: 0, runs }))
}

/** How long this boot waits before resuming, or null when nothing is pending. */
export async function planEnrichResume(): Promise<number | null> {
  const { attempts, runs } = await read()
  if (runs.length === 0) return null
  if (attempts >= MAX_ATTEMPTS) {
    console.warn(`[enrich-resume] ${attempts} restarts without progress — giving up ${runs.length} run(s)`)
    await update(() => ({ attempts: 0, runs: [] }))
    return null
  }
  await update((stored) => ({ ...stored, attempts: stored.attempts + 1 }))
  return Math.min(2 ** attempts * MINUTE, MAX_DELAY_MS)
}

/** The runs a restart cut off, oldest first. Claims them for this process. */
export async function takeInterruptedRuns(): Promise<PendingRun[]> {
  const runs = (await read()).runs.filter((run) => !owned.has(run.id))
  for (const run of runs) owned.add(run.id)
  return runs
}
