import type { Pool } from 'pg'
import type { FetchedResult } from '~/types/auction-result'
import type { PlatformCrawler } from '~/server/crawlers/types'
import { ensureEnabledCountriesLoaded, platforms } from '~/server/crawlers/registry'
import { getPool } from '~/server/utils/db'
import { throwIfTaskAborted } from '~/server/utils/exclusive-task'
import { SourcePageGoneError } from '~/server/utils/source-page-gone'
import { isSourceRateLimited } from '~/server/utils/source-rate-limit'

// Waits after the first five fetches that found no result yet; the sixth gives up.
const RETRY_HOURS = [6, 24, 72, 168, 336]
// A failed fetch says nothing about the outcome, so it costs no try. It only
// steps out of the queue, or lots the portal removed would block the rest.
const ERROR_RETRY_HOURS = 24
// A page that failed this often in a row (about two weeks) is asked monthly.
// Never dropped: a broken or unreachable portal would lose its results for good.
const MAX_FAILURES = 14
const RARE_RETRY_HOURS = 30 * 24
// A removed page is given up once it is at least the nth failure in a row, a day
// apart. Earlier failures of any kind count, so it need not have been gone before.
const GONE_AFTER = 5
export const RESULTS_PER_RUN = 200

const hoursAfter = (now: Date, hours: number) => new Date(now.getTime() + hours * 3_600_000)

/** What to store after the `attempts`th successful look at an ended auction. */
export function nextStep(result: FetchedResult, attempts: number, now: Date) {
  if (result.state === 'final') {
    const { outcome, price, currency, rental, inclExtras = false, recheckAt = null } = result
    return { outcome, price, currency, rental, inclExtras, provisional: recheckAt !== null, nextCheckAt: recheckAt }
  }
  const hours = RETRY_HOURS[attempts - 1]
  const open = { price: null, currency: null, rental: false, inclExtras: false, provisional: false }
  return hours === undefined
    ? { ...open, outcome: 'unknown' as const, nextCheckAt: null }
    : { ...open, outcome: null, nextCheckAt: hoursAfter(now, hours) }
}

interface Candidate {
  external_id: string
  detail_url_upstream: string
  attempts: number
  failures: number
  /** The stored result is shown, but may still change. */
  provisional: boolean
  /** The auction got a new date after the stored result was read. */
  moved: boolean
  day: string | null
  region: string
  authority: string
  case_number: string
  title: string | null
  address: string | null
  description: string | null
}

/** Ended auctions of one platform that are due for a look. Cancelled ones stay
 *  in: their page is the evidence for the outcome 'cancelled'. The day of
 *  margin covers time zones and extended bidding. An auction moved to a date
 *  after its last look starts over. */
async function findCandidates(db: Pool, platform: string, limit: number): Promise<Candidate[]> {
  const { rows } = await db.query<Candidate>(
    `SELECT a.external_id, fs.detail_url_upstream,
            to_char(a.auction_date_iso AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            a.region, a.authority, a.case_number, a.title, d.address, d.description,
            COALESCE(a.auction_date_iso > r.checked_at, false) AS moved,
            CASE WHEN a.auction_date_iso > r.checked_at THEN 0 ELSE COALESCE(r.attempts, 0) END AS attempts,
            CASE WHEN a.auction_date_iso > r.checked_at THEN 0 ELSE COALESCE(r.failures, 0) END AS failures,
            CASE WHEN a.auction_date_iso > r.checked_at THEN false ELSE r.provisional END AS provisional
       FROM auctions a
       JOIN auction_fetch_state fs ON fs.platform = a.platform AND fs.external_id = a.external_id
       LEFT JOIN auction_details d ON d.platform = a.platform AND d.external_id = a.external_id AND d.is_latest
       LEFT JOIN auction_results r ON r.platform = a.platform AND r.external_id = a.external_id
      WHERE a.platform = $1
        AND fs.detail_url_upstream IS NOT NULL
        AND a.auction_date_iso < now() - interval '1 day'
        AND (r.platform IS NULL OR r.next_check_at <= now() OR a.auction_date_iso > r.checked_at)
      ORDER BY r.next_check_at ASC NULLS FIRST, a.auction_date_iso DESC
      LIMIT $2`,
    [platform, limit],
  )
  return rows
}

/** A look that states nothing new about a provisional result: only the next one
 *  is scheduled, the result and the date it was read stay. */
async function reschedule(db: Pool, platform: string, externalId: string, attempts: number): Promise<void> {
  const { nextCheckAt } = nextStep({ state: 'pending' }, attempts, new Date())
  await db.query(
    'UPDATE auction_results SET attempts = $3, failures = 0, next_check_at = $4 WHERE platform = $1 AND external_id = $2',
    [platform, externalId, attempts, nextCheckAt],
  )
}

async function storeResult(db: Pool, platform: string, externalId: string, result: FetchedResult, attempts: number): Promise<void> {
  const now = new Date()
  const step = nextStep(result, attempts, now)
  // Its rechecks count tries of their own, or earlier ones would cut them short.
  const tries = step.provisional ? 0 : attempts
  await db.query(
    `INSERT INTO auction_results (platform, external_id, outcome, price, currency, rental, incl_extras, attempts, checked_at, next_check_at, provisional)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (platform, external_id) DO UPDATE SET
       outcome = EXCLUDED.outcome, price = EXCLUDED.price, currency = EXCLUDED.currency, rental = EXCLUDED.rental,
       incl_extras = EXCLUDED.incl_extras, provisional = EXCLUDED.provisional,
       attempts = EXCLUDED.attempts, failures = 0, checked_at = EXCLUDED.checked_at, next_check_at = EXCLUDED.next_check_at`,
    [platform, externalId, step.outcome, step.price, step.currency, step.rental, step.inclExtras, tries, now, step.nextCheckAt, step.provisional],
  )
}

/** Drops the result of an earlier date: it is no longer shown, and keeping the
 *  date it was read would make the row due on every run. */
async function discard(db: Pool, platform: string, externalId: string): Promise<void> {
  await db.query(
    `UPDATE auction_results SET outcome = NULL, price = NULL, currency = NULL, rental = false,
       incl_extras = false, provisional = false, attempts = 0
     WHERE platform = $1 AND external_id = $2`,
    [platform, externalId],
  )
}

/** Records the `failures`th failed fetch in a row. The outcome stays empty, so
 *  nothing is shown; only a page that is gone ends as 'unknown' (giveUp). A
 *  stored result is left as it is, with the date it was read. */
async function postpone(db: Pool, platform: string, externalId: string, failures: number): Promise<void> {
  const now = new Date()
  const nextCheckAt = hoursAfter(now, failures >= MAX_FAILURES ? RARE_RETRY_HOURS : ERROR_RETRY_HOURS)
  await db.query(
    `INSERT INTO auction_results (platform, external_id, attempts, failures, checked_at, next_check_at)
     VALUES ($1, $2, 0, $3, $4, $5)
     ON CONFLICT (platform, external_id) DO UPDATE SET
       failures = EXCLUDED.failures,
       checked_at = CASE WHEN auction_results.outcome IS NULL THEN EXCLUDED.checked_at ELSE auction_results.checked_at END,
       next_check_at = EXCLUDED.next_check_at`,
    [platform, externalId, failures, now, nextCheckAt],
  )
}

/** The page is gone for good: what the auction ended at was not published for us. */
async function giveUp(db: Pool, platform: string, externalId: string, failures: number): Promise<void> {
  await db.query(
    `INSERT INTO auction_results (platform, external_id, outcome, attempts, failures, checked_at, next_check_at)
     VALUES ($1, $2, 'unknown', 0, $3, $4, NULL)
     ON CONFLICT (platform, external_id) DO UPDATE SET
       outcome = 'unknown', failures = EXCLUDED.failures, checked_at = EXCLUDED.checked_at, next_check_at = NULL`,
    [platform, externalId, failures, new Date()],
  )
}

async function runPlatform(db: Pool, crawler: PlatformCrawler, signal: AbortSignal) {
  let checked = 0
  let failed = 0
  for (const candidate of await findCandidates(db, crawler.id, crawler.resultsPerRun ?? RESULTS_PER_RUN)) {
    throwIfTaskAborted(signal)
    const externalId = candidate.external_id
    let result: FetchedResult
    try {
      result = await crawler.fetchResult!({
        externalId,
        detailUrl: candidate.detail_url_upstream,
        day: candidate.day,
        region: candidate.region,
        authority: candidate.authority,
        caseNumber: candidate.case_number,
        title: candidate.title,
        address: candidate.address,
        description: candidate.description,
      })
    } catch (err) {
      console.warn(`[results] ${crawler.id}/${externalId}: ${(err as Error).message}`)
      // The portal wants no more requests: that is not about this auction.
      if (isSourceRateLimited(err)) break
      if (candidate.moved) await discard(db, crawler.id, externalId)
      const failures = candidate.failures + 1
      // A provisional result is shown already and stays.
      if (err instanceof SourcePageGoneError && failures >= GONE_AFTER && !candidate.provisional) {
        await giveUp(db, crawler.id, externalId, failures)
      } else {
        await postpone(db, crawler.id, externalId, failures)
      }
      failed++
      continue
    }
    const attempts = candidate.attempts + 1
    if (candidate.provisional && result.state === 'pending') await reschedule(db, crawler.id, externalId, attempts)
    else await storeResult(db, crawler.id, externalId, result, attempts)
    checked++
  }
  return { checked, failed }
}

export async function runResults(signal: AbortSignal) {
  const total = { checked: 0, failed: 0 }
  const db = getPool()
  if (!db) return { result: total }
  const countries = await ensureEnabledCountriesLoaded()
  for (const crawler of platforms) {
    if (!crawler.fetchResult || !countries.includes(crawler.country)) continue
    throwIfTaskAborted(signal)
    const { checked, failed } = await runPlatform(db, crawler, signal)
    total.checked += checked
    total.failed += failed
    console.log(`[results] ${crawler.id}: ${checked} checked, ${failed} failed`)
  }
  return { result: total }
}
