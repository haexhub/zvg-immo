import { runExternalEnrichmentTask } from '~/server/tasks/external-enrichment'
import { runReprocessTask } from '~/server/tasks/reprocess'
import type { EnrichOptions } from './enrich-worker'

/** Starts what a country's enrich asked for afterwards: extraction and location
 *  enrichment. Detached; they queue behind runs of the same country. */
export function startCountryFollowUps({ country, followUps }: EnrichOptions): void {
  if (!country || !followUps) return
  if (followUps.runExtraction) {
    void runReprocessTask({ country, force: followUps.forceExtraction, trigger: 'manual' }, { queue: true }).catch((err: unknown) => {
      console.error('[enrich] reprocess follow-up failed:', (err as Error).message)
    })
  }
  void runExternalEnrichmentTask({ country, trigger: 'manual' }, { queue: true }).catch((err: unknown) => {
    console.error('[enrich] external enrichment follow-up failed:', (err as Error).message)
  })
}
