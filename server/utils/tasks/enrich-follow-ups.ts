import { runExternalEnrichmentTask } from '~/server/tasks/external-enrichment'
import { runReprocessTask } from '~/server/tasks/reprocess'
import { addPendingRun, followUpStore, removePendingRun, type PendingRun } from '~/server/utils/enrich-resume'
import type { EnrichOptions } from './enrich-worker'

/** Runs one stored follow-up; it queues behind runs of the same country. The
 *  entry stays until it ends, so that a restart runs it again. */
export async function runCountryFollowUp(entry: PendingRun, resumed = false): Promise<void> {
  const { id, followUp, options: { country, followUps } } = entry
  // Older entries name no start: without one, a forced run would pay again.
  const runStartedAt = entry.runStartedAt ?? (resumed && !entry.tracked ? entry.startedAt : undefined)
  try {
    if (followUp === 'extraction') {
      // Its progress lands on this entry: after a restart it redoes nothing.
      await runReprocessTask(
        { country, force: followUps?.forceExtraction, trigger: 'manual' },
        { queue: true, record: { entry: { ...entry, runStartedAt }, store: followUpStore } },
      )
    } else {
      await runExternalEnrichmentTask({ country, trigger: 'manual' }, { queue: true })
    }
  } catch (err) {
    console.error(`[enrich] ${followUp} follow-up failed:`, (err as Error).message)
  }
  await removePendingRun(id)
}

/** Starts what a country's enrich asked for afterwards: extraction and location
 *  enrichment. Returns once they are stored; they run detached. */
export async function startCountryFollowUps(options: EnrichOptions): Promise<void> {
  const { country, followUps } = options
  if (!country || !followUps) return
  const kinds = followUps.runExtraction ? ['extraction', 'location'] as const : ['location'] as const
  for (const kind of kinds) {
    void runCountryFollowUp(await addPendingRun({ country, followUps, trigger: 'manual' }, kind))
  }
}
