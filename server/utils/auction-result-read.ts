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
    provisional: boolean
  }>(
    // A date moved past the last look means the auction was set up again.
    `SELECT r.outcome, r.price, r.currency, r.rental, r.incl_extras, r.checked_at, r.provisional
       FROM auction_results r
       JOIN auctions a ON a.platform = r.platform AND a.external_id = r.external_id
      WHERE r.platform = $1 AND r.external_id = $2 AND r.outcome IS NOT NULL
        AND (a.auction_date_iso IS NULL OR a.auction_date_iso <= r.checked_at)`,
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
    provisional: row.provisional,
  }
}
