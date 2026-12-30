import type { AuctionOutcome, AuctionResult } from '~/types/auction-result'
import { getPool } from './db'

/** The outcome of an ended auction. A row without one (still open, or only
 *  postponed after a failed fetch) is no result. */
export async function readAuctionResult(platform: string, externalId: string): Promise<AuctionResult | null> {
  const db = getPool()
  if (!db) return null
  const { rows } = await db.query<{
    outcome: AuctionOutcome
    price: string | null
    currency: string | null
    rental: boolean
    incl_extras: boolean
    checked_at: Date
  }>(
    `SELECT outcome, price, currency, rental, incl_extras, checked_at FROM auction_results
      WHERE platform = $1 AND external_id = $2 AND outcome IS NOT NULL`,
    [platform, externalId],
  )
  const row = rows[0]
  if (!row) return null
  return {
    outcome: row.outcome,
    price: row.price == null ? null : Number(row.price),
    currency: row.currency,
    rental: row.rental,
    inclExtras: row.incl_extras,
    checkedAt: row.checked_at.toISOString(),
  }
}
