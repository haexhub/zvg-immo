import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { UA } from './constants'

// The enrich task calls enrichOne from eight workers at once. The portal names
// no limit but is suspected of cutting off addresses that ask too much, so its
// detail pages go through two lanes with a pause after every request.
const LANES = 2
const PAUSE_MS = 500
/** Failures in a row (no connection, 5xx, a page that is no notice) that count
 *  as a refusal. A single 403 or 429 does so at once. */
const FAILURE_THRESHOLD = 5
/** How long nothing is requested after a refusal. */
const BLOCK_MS = 30 * 60_000

const lanes: Promise<unknown>[] = Array.from({ length: LANES }, () => Promise.resolve())
let nextLane = 0
let failures = 0
let blockedUntil = 0
let blockReason = ''
/** Pages that failed before. They no longer count as a sign of a refusal:
 *  a few broken notices next to each other would otherwise stop every run at
 *  the same place and keep all Polish auctions behind them from being read. */
const knownFailures = new Set<string>()

export function isPlDetailPage(html: string): boolean {
  return html.includes('notice-template-wrapper')
}

/**
 * HTML of one detail page. Once the portal refuses, every waiting call throws
 * SourceRateLimitedError: the enrich task then leaves the remaining Polish
 * auctions to its next run. A 200 page that is no notice is returned
 * for the caller to archive and reject.
 */
export function fetchPlDetailHtml(url: string): Promise<string> {
  const lane = nextLane
  nextLane = (nextLane + 1) % LANES
  let requested = false
  const run = lanes[lane]!.then(() => {
    if (Date.now() < blockedUntil) {
      throw new SourceRateLimitedError(`licytacje.komornik.pl refuses requests: ${blockReason}`)
    }
    requested = true
    return request(url)
  })
  lanes[lane] = run.catch(() => undefined).then(() => {
    if (requested) return new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  })
  return run
}

async function request(url: string): Promise<string> {
  let res: Response
  let html: string
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(30_000),
    })
    html = await res.text()
  } catch (err) {
    noteFailure(url, (err as Error).message)
    throw err
  }
  if (res.status === 429 || (res.status === 403 && !knownFailures.has(url))) {
    knownFailures.add(url)
    block(`HTTP ${res.status} for ${url}`)
    throw new SourceRateLimitedError(`licytacje.komornik.pl refuses requests: ${blockReason}`)
  }
  if (res.status >= 500) noteFailure(url, `HTTP ${res.status}`)
  if (!res.ok) throw new Error(`PL detail fetch failed: ${res.status} ${url}`)
  if (isPlDetailPage(html)) {
    failures = 0
    knownFailures.delete(url)
  } else {
    noteFailure(url, 'unexpected page')
  }
  return html
}

/** The failing call keeps its own error; only the calls after it are refused. */
function noteFailure(url: string, reason: string): void {
  if (knownFailures.has(url)) return
  knownFailures.add(url)
  if (++failures >= FAILURE_THRESHOLD) block(`${failures} failures in a row, last: ${reason} for ${url}`)
}

function block(reason: string): void {
  blockedUntil = Date.now() + BLOCK_MS
  blockReason = reason
  failures = 0
  console.warn(`[pl-komornik] detail pages refused (${reason}); not asking again for ${BLOCK_MS / 60_000} min`)
}
