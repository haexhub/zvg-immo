// A reprocess run, manual or scheduled, stays in app_settings until it ends
// (pending-runs.ts), so that a restart can queue it again. A run records when it started and how
// many auctions it has asked the LLM about: a resumed one does not pay for those
// again, and they count against its limit and budget.

import { dropExtractionFollowUps } from '~/server/utils/enrich-resume'
import { createPendingRunStore, type RunProgress, type RunStore } from '~/server/utils/pending-runs'
import { overlaps } from '~/server/utils/scoped-queue'
import { findCandidates, type Candidate, type ReprocessOptions } from './reprocess-input'
import { lockScope } from './run-scope'

export interface PendingReprocessRun extends RunProgress {
  startedAt: string
  options: ReprocessOptions
}

/** Where a run records its progress. */
export interface RunRecord {
  entry: RunProgress
  store: RunStore
}

export const pendingReprocessRuns = createPendingRunStore<PendingReprocessRun>('reprocess_pending_runs', 'reprocess-resume')

/** Stores a new run. A manual one supersedes the runs that share a country with
 *  it, so they are dropped at once: a restart must not bring them back. There
 *  is one scheduled/boot run at a time, so a new one replaces an interrupted
 *  one. */
export async function addReprocessRun(options: ReprocessOptions): Promise<RunRecord> {
  const manual = options.trigger === 'manual'
  const scope = lockScope(options)
  const entry = await pendingReprocessRuns.add({ options }, (other) => manual
    ? !overlaps(lockScope(other.options), scope)
    : other.options.trigger === 'manual')
  if (manual) await dropExtractionFollowUps((country) => overlaps([country], scope))
  return { entry, store: pendingReprocessRuns }
}

/** How long this boot waits before resuming, or null when nothing is pending.
 *  Not at all after one restart, longer while restarts bring no progress. */
export async function planReprocessResume(): Promise<number | null> {
  const attempts = await pendingReprocessRuns.countBoot()
  return attempts === null ? null : attempts && Math.min(2 ** (attempts - 1), 10) * 60_000
}

/** The options of a run that has just left the queue, recording its progress. */
export async function trackedOptions(options: ReprocessOptions, { entry, store }: RunRecord): Promise<ReprocessOptions> {
  if (!entry.runStartedAt) await store.patch(entry.id, { runStartedAt: new Date().toISOString() })
  let attempted = entry.attempted ?? 0
  return {
    ...options,
    attemptedBefore: entry.runStartedAt,
    alreadyAttempted: attempted,
    onAttempted: () => {
      void store.patch(entry.id, { attempted: ++attempted })
      void store.noteItemStored()
    },
  }
}

/** The candidates still to do; the limit covers what was done before a restart. */
export async function findRemainingCandidates(opts: ReprocessOptions, countries: readonly string[]): Promise<Candidate[]> {
  const done = opts.alreadyAttempted ?? 0
  if (opts.limit && done >= opts.limit) return []
  return await findCandidates(done && opts.limit ? { ...opts, limit: opts.limit - done } : opts, countries)
}
