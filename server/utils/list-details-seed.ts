// A list crawl is the only source of address, price and description for a
// crawler without a detail step, and later runs rebuild auctions from the
// store, so what it returned has to be stored right away.

import { sql } from 'drizzle-orm'
import type { Auction } from '~/types/auction'
import { platforms } from '~/server/crawlers/registry'
import { writeAuctionDetails } from './auction-details'
import { getDb } from './db'
import { throwIfTaskAborted } from './exclusive-task'

const CHUNK_SIZE = 500

/**
 * Writes the first details version of auctions that have none yet. Platforms
 * with a detail step are left to enrich: a coarse list address stored early
 * would be geocoded and keep the pin there after the full address arrives.
 */
export async function seedListDetails(auctions: Auction[], signal?: AbortSignal): Promise<void> {
  const db = getDb()
  if (!db) return
  const hasDetailStep = new Set(platforms.filter((p) => p.enrichOne).map((p) => p.id))
  const listOnly = auctions.filter((a) => !hasDetailStep.has(a.platform))
  for (let start = 0; start < listOnly.length; start += CHUNK_SIZE) {
    const chunk = listOnly.slice(start, start + CHUNK_SIZE)
    const identities = sql.join(chunk.map((a) => sql`(${a.platform}, ${a.externalId})`), sql`, `)
    const { rows } = await db.execute<{ platform: string; external_id: string }>(sql`
      SELECT platform, external_id FROM auction_details
      WHERE is_latest = true AND (platform, external_id) IN (${identities})
    `)
    const stored = new Set(rows.map((row) => `${row.platform}:${row.external_id}`))
    for (const auction of chunk) {
      throwIfTaskAborted(signal)
      if (stored.has(`${auction.platform}:${auction.externalId}`)) continue
      // One failed write must not cost the region its history, alerts and archive.
      try {
        await writeAuctionDetails(auction, null, { onlyFirst: true })
      } catch (err) {
        console.warn(`[list-details] ${auction.platform}:${auction.externalId}: ${(err as Error).message}`)
      }
    }
  }
}
