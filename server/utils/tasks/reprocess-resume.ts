// A manual reprocess run stays in app_settings until it ends (pending-runs.ts),
// so that a restart can queue it again. The resumed run keeps its options and
// gets `attemptedBefore`: what it already asked the LLM about is not paid again,
// and counts against its limit and budget.

import { getPool } from '~/server/utils/db'
import { createPendingRunStore } from '~/server/utils/pending-runs'
import { findCandidates, type Candidate, type ReprocessOptions } from './reprocess-input'

export interface PendingReprocessRun {
  id: string
  startedAt: string
  options: ReprocessOptions
}

export const pendingReprocessRuns = createPendingRunStore<PendingReprocessRun>('reprocess_pending_runs', 'reprocess-resume')

/** Auctions in the run's reach with an LLM attempt since it was requested. */
async function countAttempted(opts: ReprocessOptions, countries: readonly string[]): Promise<number> {
  const db = getPool()
  if (!opts.attemptedBefore || !db || countries.length === 0) return 0
  const params: unknown[] = [countries, opts.attemptedBefore]
  const conditions = ['a.country = ANY($1)', 's.llm_last_attempted_at >= $2']
  if (opts.platform) conditions.push(`a.platform = $${params.push(opts.platform)}`)
  if (opts.externalId) conditions.push(`a.external_id = $${params.push(opts.externalId)}`)
  if (opts.caseNumber) conditions.push(`a.case_number = $${params.push(opts.caseNumber)}`)
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
     FROM auction_fetch_state s
     JOIN auctions a ON a.platform = s.platform AND a.external_id = s.external_id
     WHERE ${conditions.join(' AND ')}`,
    params,
  )
  return rows[0]?.n ?? 0
}

/** The candidates still to do, and how many the run had done before a restart. */
export async function findRemainingCandidates(
  opts: ReprocessOptions,
  countries: readonly string[],
): Promise<{ candidates: Candidate[], done: number }> {
  const done = await countAttempted(opts, countries)
  if (opts.limit && done >= opts.limit) return { done, candidates: [] }
  const limit = opts.limit ? opts.limit - done : undefined
  return { done, candidates: await findCandidates({ ...opts, limit }, countries) }
}
