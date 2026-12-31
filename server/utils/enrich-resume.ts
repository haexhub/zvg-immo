// Every enrich run, scheduled or manual, and each follow-up of a country run
// stays in app_settings until it ends (pending-runs.ts); the boot plugin queues
// what a restart cut off. What a run already stored per auction is not repeated
// (enrich-work-selection.ts).

import { createPendingRunStore, type RunProgress, type RunStore } from './pending-runs'
import type { EnrichOptions } from './tasks/enrich-worker'

const MINUTE = 60_000
// Deploys come in series, so a run is resumed often. The wait grows while
// restarts bring no progress: each resume crawls the portals.
const MAX_DELAY_MS = 10 * MINUTE

export interface PendingRun extends RunProgress {
  /** When the run was first requested; survives every restart. */
  startedAt: string
  options: EnrichOptions
  /** Set for a follow-up of a finished country enrich (enrich-follow-ups.ts). */
  followUp?: 'extraction' | 'location'
  /** Set on every entry whose follow-up records its start; older ones lack it. */
  tracked?: boolean
}

const store = createPendingRunStore<PendingRun>('enrich_pending_runs', 'enrich-resume')

/** Stores a new run. There is one scheduled/boot run at a time and it covers
 *  every country, so a new one replaces an interrupted one. */
export function addPendingRun(options: EnrichOptions, followUp?: PendingRun['followUp']): Promise<PendingRun> {
  return store.add(
    { options, followUp, tracked: true },
    (other) => options.trigger === 'manual' || other.options.trigger === 'manual',
  )
}

/** For a follow-up's extraction, which records its own progress. */
export const followUpStore: RunStore = store
/** A manual reprocess run replaces the extraction follow-ups it shares a
 *  country with: a restart must not bring them back. */
export const dropExtractionFollowUps = (replaced: (country: string) => boolean): Promise<void> =>
  store.drop((run) => run.followUp === 'extraction' && replaced(run.options.country!))
export const removePendingRun = store.remove
export const noteEnrichItemStored = store.noteItemStored
export const takeInterruptedRuns = store.takeInterrupted

/** How long this boot waits before resuming, or null when nothing is pending. */
export async function planEnrichResume(): Promise<number | null> {
  const attempts = await store.countBoot()
  return attempts === null ? null : Math.min(2 ** attempts * MINUTE, MAX_DELAY_MS)
}
