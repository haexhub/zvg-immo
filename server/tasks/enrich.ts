import { recordTaskRunEnd, recordTaskRunStart } from '~/server/utils/task-runs'
import { isTaskActive, runExclusiveTask } from '~/server/utils/exclusive-task'
import { isAutomaticCrawlingEnabled } from '~/server/utils/automatic-task-gate'
import { markEnrichRunEnded, markEnrichRunStarted, nextEnrichResume } from '~/server/utils/enrich-resume'
import { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'
import { ensureEnabledCountriesLoaded, listRegions, platforms } from '../crawlers/registry'
import { trackCrawl } from '../utils/crawl-activity'

export { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'

function crawlScope({ country, identities }: EnrichOptions): string[] {
  if (identities?.length) {
    return identities.flatMap(({ platform }) => platforms.find((p) => p.id === platform)?.country ?? [])
  }
  return country ? [country.toLowerCase()] : [...new Set(listRegions().map((region) => region.country))]
}

/**
 * Manual triggers call this directly instead of Nitro's `runTask`, which
 * returns an already-running task for a duplicate name and silently drops the
 * new payload (same reasoning as runReprocessTask). Unlike reprocess, a newer
 * manual run queues behind the active one instead of aborting it: an aborted
 * enrich loses its crawl and the whole finalize phase (list-data persistence,
 * current-auction mirror, observations, relationships) until the next cron
 * run — far too costly for a single-auction retry or another country's click.
 * A scheduled/boot run skips while one is active or queued. A resume of an
 * interrupted run queues like a manual one and only then checks whether there
 * is still something to resume: a cron run ahead of it may have done the work.
 * ponytail: queued payloads are not coalesced — repeated identical clicks run
 * back to back; dedupe would need a payload-keyed queue in runExclusiveTask.
 */
export async function runEnrichTask(options: EnrichOptions = {}): Promise<Awaited<ReturnType<typeof runEnrich>> | Record<string, never>> {
  if (options.trigger !== 'manual' && !await isAutomaticCrawlingEnabled()) {
    console.log('[enrich] automatic crawling disabled — skipping scheduled/boot run')
    return {}
  }
  if (options.trigger !== 'manual' && !options.resumeInterrupted && isTaskActive('enrich')) {
    console.log('[enrich] a run is already active — skipping scheduled/boot run')
    return {}
  }
  // No await up to runExclusiveTask (see isTaskActive): registered right away.
  // A resume lists nothing until it knows that there is something to resume.
  const activity = trackCrawl(options.resumeInterrupted ? [] : crawlScope(options))
  return await runExclusiveTask('enrich', async (signal) => {
    // The switch may have been turned off while the resume was queued.
    if (options.resumeInterrupted && !await isAutomaticCrawlingEnabled()) {
      console.log('[enrich] automatic crawling disabled — skipping the queued resume')
      return {}
    }
    const resume = options.resumeInterrupted ? await nextEnrichResume() : 0
    if (resume === null) return {}
    if (resume > 0) console.log(`[enrich] resuming the run a restart interrupted (attempt ${resume})`)
    // Manual runs carry their own scope and leave the marker of an interrupted
    // automatic run alone.
    const resumable = options.trigger !== 'manual'
    if (resumable) await markEnrichRunStarted(resume)
    // The enabled countries may not have been loaded when the run was queued.
    await ensureEnabledCountriesLoaded()
    activity.start(crawlScope(options))
    await recordTaskRunStart('enrich')
    try {
      const outcome = await runEnrich(options, signal)
      await recordTaskRunEnd('enrich', { result: outcome.result, warning: outcome.warning })
      return outcome
    } catch (err) {
      await recordTaskRunEnd('enrich', { error: (err as Error).message })
      throw err
    } finally {
      if (resumable) await markEnrichRunEnded()
    }
  }, { queue: true }).finally(() => activity.end())
}

export default defineTask({
  meta: {
    name: 'enrich',
    description:
      'Crawl all regions, fetch detail pages, and download/archive documents + photos. No extraction — see the reprocess task.',
  },
  async run(event) {
    return await runEnrichTask((event?.payload ?? {}) as EnrichOptions)
  },
})
