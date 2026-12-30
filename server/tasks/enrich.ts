import { logTaskMemory } from '~/server/utils/memory-diagnostics'
import { startEnrichRunStatus } from '~/server/utils/enrich-run-status'
import { createScopedQueue } from '~/server/utils/scoped-queue'
import { resolveEnrichLanes } from '~/server/utils/tasks/enrich-lanes'
import { isAutomaticCrawlingEnabled } from '~/server/utils/automatic-task-gate'
import { markEnrichRunEnded, markEnrichRunStarted, nextEnrichResume } from '~/server/utils/enrich-resume'
import { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'
import { ensureEnabledCountriesLoaded, listRegions, platforms } from '../crawlers/registry'
import { trackCrawl } from '../utils/crawl-activity'

export { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'

const queue = createScopedQueue('enrich', resolveEnrichLanes)

function crawlScope({ country, identities }: EnrichOptions): string[] {
  if (identities?.length) {
    return identities.flatMap(({ platform }) => platforms.find((p) => p.id === platform)?.country ?? [])
  }
  return country ? [country.toLowerCase()] : [...new Set(listRegions().map((region) => region.country))]
}

/** The countries a run must have to itself; null for a run over all of them
 *  (its list is only known once the enabled countries are loaded). */
function lockScope(options: EnrichOptions): string[] | null {
  if (!options.country && !options.identities?.length) return null
  // Platforms no longer registered name no country: better alone than unguarded.
  const countries = crawlScope(options)
  return countries.length > 0 ? countries : null
}

/**
 * Manual triggers call this directly instead of Nitro's `runTask`, which
 * returns an already-running task for a duplicate name and silently drops the
 * new payload (same reasoning as runReprocessTask). A newer run never aborts
 * an older one: an aborted enrich loses its crawl and the whole finalize phase
 * (list-data persistence, current-auction mirror, observations, relationships)
 * until the next cron run. Runs for different countries share the time, up to
 * the lane limit (/settings); the others wait (scoped-queue.ts).
 * A scheduled/boot run skips while one is active or queued. A resume of an
 * interrupted run queues like a manual one and only then checks whether there
 * is still something to resume: a cron run ahead of it may have done the work.
 * ponytail: queued payloads are not coalesced — repeated identical clicks run
 * back to back; dedupe would need a payload-keyed queue.
 */
export async function runEnrichTask(options: EnrichOptions = {}): Promise<Awaited<ReturnType<typeof runEnrich>> | Record<string, never>> {
  if (options.trigger !== 'manual' && !await isAutomaticCrawlingEnabled()) {
    console.log('[enrich] automatic crawling disabled — skipping scheduled/boot run')
    return {}
  }
  if (options.trigger !== 'manual' && !options.resumeInterrupted && queue.isActive()) {
    console.log('[enrich] a run is already active — skipping scheduled/boot run')
    return {}
  }
  // A resume with nothing to resume must not wait in the queue as a run over
  // every country: later runs would not overtake it.
  if (options.resumeInterrupted && await nextEnrichResume() === null) return {}
  // Else no await up to queue.run: registered right away, so isActive() sees it.
  // A resume lists nothing until it knows that there is something to resume.
  const activity = trackCrawl(options.resumeInterrupted ? [] : crawlScope(options))
  return await queue.run(lockScope(options), async () => {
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
    const status = await startEnrichRunStatus()
    // One line per run: the status only logs the first start and the last end.
    const label = `enrich[${lockScope(options)?.join('+') ?? 'all'}]`
    logTaskMemory(label, 'start')
    try {
      const outcome = await runEnrich(options, undefined, status.progress)
      await status.end({ result: outcome.result, warning: outcome.warning })
      return outcome
    } catch (err) {
      await status.end({ error: (err as Error).message })
      throw err
    } finally {
      logTaskMemory(label, 'end')
      if (resumable) await markEnrichRunEnded()
    }
  }).finally(() => activity.end())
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
