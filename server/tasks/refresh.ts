// Crawls every registered region and writes results to the persistent list cache
// so /api/auctions can serve requests without hitting upstream portals on each call.
//
// Triggered hourly by the scheduled task config in nuxt.config.ts and once on
// server startup via server/plugins/refresh-bootstrap.ts. Each region is only
// re-crawled when its cache is older than its portal's interval
// (server/crawlers/crawl-cadence.ts), so hourly ticks keep robust portals
// fresh without over-polling rate-limited ones.

import { crawlSingle, ensureEnabledCountriesLoaded, listRegions } from '../crawlers/registry'
import { regionRefreshIntervalMs } from '../crawlers/crawl-cadence'
import { matchAlerts } from '../utils/alert-matching'
import { recordObservations } from '../utils/history'
import { archiveAuction } from '../utils/raw-archive'
import { ensureAuctionIdentity } from '../utils/current-auctions'
import { seedListDetails } from '../utils/list-details-seed'
import { writeAuctionCrawlFetchState } from '../utils/auction-fetch-state'
import { recordCrawlScope, regionCrawlAgeMs } from '../utils/crawl-state'
import { drainOutbox } from '../utils/storage-uploader'
import { runExclusiveTask, throwIfTaskAborted } from '../utils/exclusive-task'
import { isAutomaticCrawlingEnabled } from '../utils/automatic-task-gate'
import { markCountryBusy, trackCrawl } from '../utils/crawl-activity'

export default defineTask({
  meta: {
    name: 'refresh',
    description: 'Crawl all registered regions and persist results to the list cache.',
  },
  async run() {
    if (!await isAutomaticCrawlingEnabled()) {
      console.log('[refresh] automatic crawling disabled — skipping scheduled/boot run')
      return {}
    }
    return await runExclusiveTask('refresh', runRefresh)
  },
})

// Region key -> when the last refresh attempt of it started. crawl_state only
// advances on success (MIN over the region's platforms), so a region with one
// failing or incomplete platform looked due again every hour and its whole
// platform set was re-crawled hourly — bg/all re-walked alo.bg's ~1,140 list
// pages every hour despite its 24 h cadence, provoking more 429s. The cadence
// now also holds after a failed attempt.
// ponytail: process-local, so a restart allows one early re-attempt per
// region; persist it next to crawl_state if restarts make that matter.
const lastAttemptAt = new Map<string, number>()

async function runRefresh(signal: AbortSignal) {
  const startedAt = Date.now()
  const capturedAt = new Date(startedAt).toISOString()
  await ensureEnabledCountriesLoaded()
  const regions = listRegions()
  console.log(`[refresh] start — ${regions.length} regions`)

  let ok = 0
  let failed = 0
  const failureMessages: string[] = []
  let skipped = 0
  let cursor = 0

  // Background cadence: skip a region whose cache is still fresh enough for
  // its portal's interval (rate-limit / IP-ban protection). A cold region
  // (age === null) or one past its interval is crawled. The hourly cron
  // thus keeps robust portals current while sparing sensitive ones. Decided
  // up front so /settings knows which countries this run still has to crawl.
  const due: typeof regions = []
  for (const r of regions) {
    throwIfTaskAborted(signal)
    const platformIds = r.platforms.map((p) => p.id)
    const interval = regionRefreshIntervalMs(platformIds)
    const attemptedAt = lastAttemptAt.get(`${r.country}/${r.code}`)
    const age = await regionCrawlAgeMs(r.country, r.code, platformIds)
    if ((age !== null && age < interval) || (attemptedAt !== undefined && Date.now() - attemptedAt < interval)) {
      skipped++
      continue
    }
    due.push(r)
  }
  const activity = trackCrawl(due.map((r) => r.country))
  activity.start()

  async function worker() {
    while (cursor < due.length) {
      throwIfTaskAborted(signal)
      const r = due[cursor++]
      if (!r) continue
      const regionKey = `${r.country}/${r.code}`
      // The run's start, like the capturedAt recordCrawlScope stamps: a
      // per-region timestamp taken later in the run would make the next
      // hourly run see an hourly region as not yet due.
      lastAttemptAt.set(regionKey, startedAt)
      const release = markCountryBusy(r.country)
      try {
        const result = await crawlSingle({
          country: r.country,
          region: r.code,
          immobilienOnly: true,
          enrichDetails: false,
        })
        throwIfTaskAborted(signal)
        // Must precede archiveAuction below: artifact_captures/artifact_versions
        // carry an FK on (platform, external_id) -> auctions, so the identity
        // has to exist before the first archive write for this auction.
        await ensureAuctionIdentity(result.auctions)
        // Only after the identities exist can they be stamped as still-offered.
        await recordCrawlScope(r.country, r.code, result, capturedAt)
        await writeAuctionCrawlFetchState(result.auctions)
        await seedListDetails(result.auctions, signal)
        // History and raw-archive writes are part of a successful crawl: their
        // failures propagate into this region's visible failure result.
        // Alert delivery remains independently fault-tolerant.
        await recordObservations(result, capturedAt, 'list')
        await matchAlerts(r.country, r.code, result)
        for (const a of result.auctions) {
          throwIfTaskAborted(signal)
          await archiveAuction(a, capturedAt)
        }
        ok++
      } catch (err) {
        const message = `${r.country}/${r.code}: ${(err as Error).message}`
        console.warn(`[refresh] ${message}`)
        failureMessages.push(message)
        failed++
      } finally {
        release()
        activity.finished(r.country)
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: 4 }, worker))
  } finally {
    activity.end()
  }

  // Drain the raw-archive outbox to Supabase Storage once per run
  // (best-effort, never throws) — this is the single scheduled trigger
  // point for the uploader (see server/utils/storage-uploader.ts).
  const upload = await drainOutbox()
  if (upload.uploaded > 0 || upload.failed > 0 || upload.missing > 0) {
    console.log(
      `[refresh] archive upload: ${upload.uploaded} ok, ${upload.failed} failed, ${upload.missing} missing local`,
    )
  }
  if (upload.failed > 0) {
    failureMessages.push(`${upload.failed} Roharchiv-Upload(s) fehlgeschlagen`)
  }

  const durationMs = Date.now() - startedAt
  console.log(
    `[refresh] done in ${(durationMs / 1000).toFixed(0)}s — ${ok} ok, ${failed} failed, ${skipped} skipped`,
  )
  // Individual regions fail routinely and for reasons outside our control (BOE's
  // captcha, an upstream 429 — see server/crawlers/crawl-cadence.ts). Throwing
  // on any of them would mark practically every hourly run as failed and make
  // the signal worthless. Only a run that crawled nothing at all is a real
  // outage; partial failures stay in the per-region warnings logged above.
  if (failureMessages.length > 0) {
    console.warn(
      `[refresh] ${failureMessages.length} region(s) failed: ${failureMessages.slice(0, 20).join('; ')}`,
    )
  }
  if (ok === 0 && failed > 0) {
    throw new Error(`Refresh komplett fehlgeschlagen (${failed} Quellen): ${failureMessages.slice(0, 20).join('; ')}`)
  }
  return { result: { ok, failed, skipped, durationMs } }
}
