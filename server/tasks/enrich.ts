import { logTaskMemory } from '~/server/utils/memory-diagnostics'
import { createSharedRunStatus } from '~/server/utils/shared-run-status'
import { createScopedQueue } from '~/server/utils/scoped-queue'
import { resolveEnrichLanes } from '~/server/utils/tasks/enrich-lanes'
import { lockScope } from '~/server/utils/tasks/run-scope'
import { isAutomaticCrawlingEnabled } from '~/server/utils/automatic-task-gate'
import { addPendingRun, removePendingRun, takeInterruptedRuns, type PendingRun } from '~/server/utils/enrich-resume'
import { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'
import { runCountryFollowUp, startCountryFollowUps } from '../utils/tasks/enrich-follow-ups'
import { ensureEnabledCountriesLoaded, listRegions, platforms } from '../crawlers/registry'
import { trackCrawl } from '../utils/crawl-activity'

export { runEnrich, type EnrichOptions } from '../utils/tasks/enrich-worker'

const queue = createScopedQueue('enrich', resolveEnrichLanes)
const startRunStatus = createSharedRunStatus('enrich')
// Scheduled and boot runs that are active or queued.
let automaticRuns = 0

function crawlScope({ country, identities }: EnrichOptions): string[] {
  if (identities?.length) {
    return identities.flatMap(({ platform }) => platforms.find((p) => p.id === platform)?.country ?? [])
  }
  return country ? [country.toLowerCase()] : [...new Set(listRegions().map((region) => region.country))]
}

/**
 * Manual triggers call this directly instead of Nitro's `runTask`, which
 * returns an already-running task for a duplicate name and silently drops the
 * new payload (same reasoning as runReprocessTask). A newer run never aborts
 * an older one: an aborted enrich loses its crawl and the whole finalize phase
 * (list-data persistence, current-auction mirror, observations, relationships)
 * until the next cron run. Runs for different countries share the time, up to
 * the lane limit (/settings); the others wait (scoped-queue.ts).
 * A scheduled/boot run queues behind manual runs, so that a stream of single
 * retries cannot keep it from ever starting, and skips only while another
 * scheduled/boot run is active or queued. Every run is stored until it ends, so
 * that a restart queues it again (enrich-resume.ts).
 * ponytail: queued payloads are not coalesced — repeated identical clicks run
 * back to back; dedupe would need a payload-keyed queue.
 */
export async function runEnrichTask(
  options: EnrichOptions = {},
  resumed?: PendingRun,
): Promise<Awaited<ReturnType<typeof runEnrich>> | Record<string, never>> {
  const automatic = options.trigger !== 'manual'
  // Not for a resumed run: waiting here would queue it behind the manual runs
  // resumed after it. resumeEnrichRuns has checked the switch.
  if (automatic && !resumed && !await isAutomaticCrawlingEnabled()) {
    console.log('[enrich] automatic crawling disabled — skipping scheduled/boot run')
    return {}
  }
  if (automatic && !resumed && automaticRuns > 0) {
    console.log('[enrich] a scheduled/boot run is already active — skipping this one')
    return {}
  }
  // No await up to the count below, so that the next tick sees this run.
  const activity = trackCrawl(crawlScope(options))
  if (automatic) automaticRuns++
  // Stored before it waits: a restart must not lose a queued run.
  const pending = resumed ? Promise.resolve(resumed) : addPendingRun(options)
  return await queue.run(lockScope(options), async () => {
    const run = await pending
    // The switch may have been turned off while the run was queued.
    if (automatic && !await isAutomaticCrawlingEnabled()) {
      console.log('[enrich] automatic crawling disabled — skipping the queued run')
      await removePendingRun(run.id)
      return {}
    }
    // A forced or scoped run redoes everything it lists: not what it already
    // did before the restart.
    const redoes = options.force || (options.identities?.length ?? 0) > 0
    // The enabled countries may not have been loaded when the run was queued.
    await ensureEnabledCountriesLoaded()
    activity.start(crawlScope(options))
    const status = await startRunStatus()
    // One line per run: the status only logs the first start and the last end.
    const label = `enrich[${lockScope(options)?.join('+') ?? 'all'}]`
    logTaskMemory(label, 'start')
    try {
      const outcome = await runEnrich(
        resumed && redoes ? { ...options, doneSince: run.startedAt } : options,
        undefined,
        (progress, extra) => {
          // The country table stops showing a country once its share is done,
          // not only when the whole run ends. No total yet: still crawling.
          if (Number(progress.archivedTotal) > 0) {
            for (const [country, share] of Object.entries(extra?.progressByCountry ?? {})) {
              if (Number(share.archivedDone) >= Number(share.archivedTotal)) activity.finished(country)
            }
          }
          return status.progress(progress, extra)
        },
      )
      await status.end({ result: outcome.result, warning: outcome.warning })
      // Stored before this run's own entry goes, so a restart finds one of them.
      await startCountryFollowUps(options)
      return outcome
    } catch (err) {
      await status.end({ error: (err as Error).message })
      throw err
    } finally {
      logTaskMemory(label, 'end')
      await removePendingRun(run.id)
    }
  }).finally(() => {
    if (automatic) automaticRuns--
    activity.end()
  })
}

/** Queues the runs a restart cut off, in the order they were requested. */
export async function resumeEnrichRuns(): Promise<void> {
  let runs = await takeInterruptedRuns()
  // Dropped before queueing: a skipped all-country run would still hold up
  // every run behind it until the runs ahead have finished.
  if (!await isAutomaticCrawlingEnabled()) {
    const skipped = runs.filter((run) => !run.followUp && run.options.trigger !== 'manual')
    await Promise.all(skipped.map((run) => removePendingRun(run.id)))
    runs = runs.filter((run) => !skipped.includes(run))
  }
  if (runs.length > 0) console.log(`[enrich] resuming ${runs.length} interrupted run(s)`)
  await Promise.all(runs.map((run) => run.followUp
    ? runCountryFollowUp(run, true)
    : runEnrichTask(run.options, run).catch((err: unknown) => {
        console.error('[enrich] resumed run failed:', (err as Error).message)
      })))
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
