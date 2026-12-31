import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { FI_BASE, UA } from './constants'

/** `netAuctionStatus` as the portal's own page reads it. W: taking bids,
 *  E: "ended, bids being checked", A and P: "bid approved", R: "bid rejected",
 *  S: "sold", N: "ended, no bids". */
const OPEN = new Set(['W', 'E'])
const PRICED = { A: 'awarded', P: 'awarded', S: 'sold', R: 'bid_not_sold' } as const

/** Only these fields are read: the same JSON carries contact persons and the
 *  bid history, which must never be stored or logged. */
interface FiEntryState {
  id?: number
  /** The portal has emptied the auction: no status and no bids are left. */
  isExpired?: boolean
  isCancelled?: boolean
  fundsAreCanceled?: boolean
  netAuctionStatus?: string | null
  bidCount?: number | null
  highestBid?: number | null
}

export function parseFiResult(body: unknown, externalId: string): FetchedResult {
  const entry = (body as { entry?: FiEntryState } | null)?.entry
  if (!entry || String(entry.id) !== externalId) throw new Error(`huutokaupat.com result: not this auction (${externalId})`)

  const final = { state: 'final', currency: 'EUR', rental: false } as const
  if (entry.isExpired) return { state: 'pending' }
  if (entry.isCancelled) return { ...final, outcome: 'cancelled', price: null }
  // What this flag means next to a status is not known.
  if (entry.fundsAreCanceled) return { state: 'pending' }

  const status = entry.netAuctionStatus ?? ''
  if (OPEN.has(status)) return { state: 'pending' }
  if (status === 'N') {
    if (entry.bidCount !== 0) throw new Error(`huutokaupat.com result: "no bids" with bids for ${externalId}`)
    return { ...final, outcome: 'no_bid', price: null }
  }
  if (!Object.hasOwn(PRICED, status)) throw new Error(`huutokaupat.com result: unknown status "${status}"`)
  if (!entry.bidCount || !entry.highestBid) throw new Error(`huutokaupat.com result: no price for ${externalId}`)
  // Bids with VAT added carry more than two decimals.
  const price = Math.round(entry.highestBid * 100) / 100
  return { ...final, outcome: PRICED[status as keyof typeof PRICED], price }
}

export async function fetchResult({ externalId }: { externalId: string }): Promise<FetchedResult> {
  const res = await fetch(`${FI_BASE}/api/net-auctions/${externalId}`, {
    headers: { Accept: 'application/json', 'User-Agent': UA },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`huutokaupat.com result ${externalId}: HTTP ${res.status}`)
  // Not rethrown: a JSON error message quotes the body.
  const body: unknown = await res.json().catch(() => null)
  if (body === null) throw new Error('huutokaupat.com result: unreadable response')
  return parseFiResult(body, externalId)
}
