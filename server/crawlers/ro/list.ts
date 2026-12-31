import type { Auction } from '~/types/auction'
import { toAuctionWallClock } from '~/lib/auction-time'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { retryTransient, TransientUpstreamError } from '../transient-retry'
import { COUNTRY, RO_BASE } from './constants'
import { toAuction, type RepesEntry } from './entry'

const PAGE_SIZE = 16
/** Far more than the register holds; stops a portal that never runs out. */
const MAX_PAGES = 500
/** The register's pages overlap and skip entries, differently in each order. */
const ORDERS = ['DATE_FAR', 'DATE_CLOSE']

function fetchPage(order: string, page: number): Promise<{ totalCount: number; entries: RepesEntry[] }> {
  const url = `${RO_BASE}/api/auctions?pageSize=${PAGE_SIZE}&page=${page}&sortParams=${order}`
  return retryTransient(async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    throwIfRateLimited(res)
    if (res.status >= 500) throw new TransientUpstreamError(`REPES ${url}: HTTP ${res.status}`)
    if (!res.ok) throw new Error(`REPES ${url}: HTTP ${res.status}`)
    return res.json()
  })
}

/** Announced property auctions from today on. */
export async function fetchAllListings(now = new Date()): Promise<{ auctions: Auction[]; complete: boolean }> {
  const seen = new Map<string, RepesEntry>()
  let total = 0
  for (const order of ORDERS) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { totalCount, entries } = await fetchPage(order, page)
      total = Math.max(total, totalCount)
      for (const entry of entries) seen.set(`${entry.caseId}-${entry.id}`, entry)
      if (!entries.length || (page + 1) * PAGE_SIZE >= totalCount) break
    }
  }
  const today = toAuctionWallClock(now.toISOString(), COUNTRY)!.slice(0, 10)
  const auctions = [...seen.values()]
    .filter((entry) => entry.asset.type === 'IMO')
    .map(toAuction)
    .filter((a) => a.auctionDateIso != null && a.auctionDateIso.slice(0, 10) >= today)
  return { auctions, complete: seen.size >= total * 0.95 }
}
