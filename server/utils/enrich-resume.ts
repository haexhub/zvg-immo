// Every enrich run, scheduled or manual, stays in app_settings until it ends. A
// restart (mostly a deploy) kills the run without ending it, so what outlives
// its process is unfinished work: the boot plugin queues it again. What a run
// already stored per auction is not repeated (enrich-work-selection.ts).

import { randomUUID } from 'node:crypto'
import { readSetting, writeSetting } from './app-settings-store'
import { getPool } from './db'
import type { EnrichOptions } from './tasks/enrich-worker'

const KEY = 'enrich_pending_runs'
const MINUTE = 60_000
// A run is never given up: deploys come in series. The wait only grows while
// restarts bring no progress, so that a crash loop does not crawl the portals
// every other minute.
const MAX_DELAY_MS = 10 * MINUTE

export interface PendingRun {
  id: string
  /** When the run was first requested; survives every restart. */
  startedAt: string
  options: EnrichOptions
}

interface Stored {
  /** Boots that found pending runs since one of them last got somewhere. */
  attempts: number
  runs: PendingRun[]
}

// Runs of this process: they are active or queued, not interrupted.
const owned = new Set<string>()
let lastWrite: Promise<unknown> = Promise.resolve()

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
export async function addPendingRun(options: EnrichOptions): Promise<PendingRun> {
  const run = { id: randomUUID(), startedAt: new Date().toISOString(), options }
  owned.add(run.id)
  await update(({ attempts, runs }) => ({
    attempts,
    runs: [...runs.filter((other) => options.trigger === 'manual' || other.options.trigger === 'manual'), run],
  }))
  return run
}

export async function removePendingRun(id: string): Promise<void> {
  owned.delete(id)
  await update(({ attempts, runs }) => ({ attempts, runs: runs.filter((run) => run.id !== id) }))
}

/** A run got somewhere, so the next restart need not wait long. */
export async function noteEnrichProgress(): Promise<void> {
  await update(({ runs }) => ({ attempts: 0, runs }))
}

/** How long this boot waits before resuming, or null when nothing is pending. */
export async function planEnrichResume(): Promise<number | null> {
  const { attempts, runs } = await read()
  if (runs.length === 0) return null
  await update((stored) => ({ ...stored, attempts: stored.attempts + 1 }))
  return Math.min(2 ** attempts * MINUTE, MAX_DELAY_MS)
}

/** The runs a restart cut off, oldest first. Claims them for this process. */
export async function takeInterruptedRuns(): Promise<PendingRun[]> {
  const runs = (await read()).runs.filter((run) => !owned.has(run.id))
  for (const run of runs) owned.add(run.id)
  return runs
}
