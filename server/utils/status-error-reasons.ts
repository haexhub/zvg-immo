// The most frequent failure reason per country, for the settings overview.
// The counts themselves come from crawl-status.ts and llm-status.ts; a missing
// reason only drops the hint there.

import { MAX_LLM_FAILURES } from '~/lib/llm-limits'
import { readCrawlErrorMessages } from './crawl-status'
import { CURRENT_AUCTION_CONDITIONS } from './current-auction-sql'
import { getPool } from './db'

export interface ErrorMessageCount {
  country: string
  message: string
  count: number
}

export interface ErrorReason {
  message: string
  count: number
}

const MAX_REASON_LENGTH = 160

/** Drops what differs per auction (addresses, ids, numbers), so equal failures
 *  count as one. HTTP status codes stay: they are the reason. */
export function shortErrorReason(message: string): string {
  const cleaned = message
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>)\]]+/gi, '…')
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, '…')
    .replace(/\b(?=[a-f]*\d)[\da-f]{12,}\b/gi, '…')
    .replace(/(?<![\w-])\d+(?:[.,:/-]\d+)*(?=(?:ms|s|min|kb|mb)?(?![\w-]))/gi, (match) => (/^[45]\d\d$/.test(match) ? match : '…'))
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > MAX_REASON_LENGTH ? `${cleaned.slice(0, MAX_REASON_LENGTH).trimEnd()}…` : cleaned
}

export function topReasonByCountry(rows: ErrorMessageCount[]): Record<string, ErrorReason> {
  const counts = new Map<string, Map<string, number>>()
  for (const { country, message, count } of rows) {
    const reason = shortErrorReason(message)
    if (!reason) continue
    const byReason = counts.get(country) ?? new Map<string, number>()
    byReason.set(reason, (byReason.get(reason) ?? 0) + count)
    counts.set(country, byReason)
  }
  return Object.fromEntries([...counts].map(([country, byReason]) => {
    const [message, count] = [...byReason].reduce((top, entry) => (entry[1] > top[1] ? entry : top))
    return [country, { message, count }]
  }))
}

/** Last failed extraction call of every locked auction: the same auctions as
 *  classifyLlmStatus's 'error' bucket, and the same message as the country
 *  page's list (llm-status/[country].get.ts). */
async function readLlmErrorMessages(): Promise<ErrorMessageCount[]> {
  const db = getPool()
  if (!db) return []
  const { rows } = await db.query<{ country: string; message: string; count: string }>(
    `WITH locked AS (
       SELECT a.platform, a.external_id, a.country
       FROM auction_fetch_state s
       JOIN auctions a ON a.platform = s.platform AND a.external_id = s.external_id
       WHERE s.llm_failures >= $1 AND a.cancelled = false AND ${CURRENT_AUCTION_CONDITIONS.join(' AND ')}
         AND NOT EXISTS (SELECT 1 FROM auction_details d
                         WHERE d.platform = s.platform AND d.external_id = s.external_id
                           AND NOT d.is_trial AND d.llm_analyzed_at IS NOT NULL)
     ),
     last_error AS (
       SELECT DISTINCT ON (e.platform, e.external_id) l.country, e.error_message
       FROM llm_usage_events e
       JOIN locked l ON l.platform = e.platform AND l.external_id = e.external_id
       WHERE e.task = 'extraction' AND e.status = 'failed' AND e.source IS DISTINCT FROM 'admin-trial'
       ORDER BY e.platform, e.external_id, e.occurred_at DESC
     )
     SELECT country, error_message AS message, count(*) AS count
     FROM last_error WHERE error_message IS NOT NULL GROUP BY country, error_message`,
    [MAX_LLM_FAILURES],
  )
  return rows.map((row) => ({ ...row, count: Number(row.count) }))
}

export interface StatusErrorReasons {
  crawl: Record<string, ErrorReason>
  llm: Record<string, ErrorReason>
}

/** One failing query must not hide the reasons of the other step. */
export async function readStatusErrorReasons(): Promise<StatusErrorReasons> {
  const [crawl, llm] = await Promise.all(([['crawl', readCrawlErrorMessages], ['llm', readLlmErrorMessages]] as const).map(async ([stage, read]) => {
    try {
      return topReasonByCountry(await read())
    } catch (err) {
      console.warn(`[status-error-reasons] ${stage} failed: ${(err as Error).message}`)
      return {}
    }
  }))
  return { crawl: crawl!, llm: llm! }
}
