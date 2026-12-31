import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'

/** Auction statuses the portal's translations list (translator.json). */
const CALLED_OFF = new Set(['cancelled', 'abandoned', 'annulment'])
const OPEN = new Set(['draft', 'upcoming', 'bidding', 'objections', 'drawn', 'deferred', 'deleted'])
const ENDED = new Set(['finished', 'paid'])

/** First look after the overbid window. Short: the portal drops an ended lot
 *  about when the window closes. */
const OVERBID_BUFFER_MS = 60 * 60_000
/** How long the bailiff's decision on an overbid can still appear. Until then
 *  the price stays provisional and is looked at daily. */
const DECISION_MS = 14 * 24 * 60 * 60_000
const DAY_MS = 24 * 60 * 60_000

/** Only these fields are read: the same JSON carries bidders' names and bank
 *  account numbers, which must never be stored or logged. */
interface CzAuctionState {
  hash?: string
  status?: string
  current_price?: number | null
  currency?: string | null
  result?: { status?: string } | null
  overbid_end_at?: string | null
  /** An object keyed by id, or [] when there are none. */
  documents?: Record<string, { document_type?: string | null }> | null
}

function readState(html: string): CzAuctionState | null {
  try {
    return JSON.parse(load(html)('[data-auction]').attr('data-auction') ?? '') as CzAuctionState
  } catch {
    // Not rethrown: a JSON error message quotes the page.
    return null
  }
}

export function parseCzResult(html: string, hash: string, now = new Date()): FetchedResult {
  const auction = readState(html)
  if (auction?.hash !== hash || !auction.status) throw new Error(`portaldrazeb.cz result: not an auction page for ${hash}`)

  const final = { state: 'final', currency: 'CZK', rental: false } as const
  if (CALLED_OFF.has(auction.status)) return { ...final, outcome: 'cancelled', price: null }
  if (OPEN.has(auction.status)) return { state: 'pending' }
  if (!ENDED.has(auction.status)) throw new Error(`portaldrazeb.cz result: unknown status "${auction.status}"`)

  const result = auction.result?.status
  if (!result) return { state: 'pending' }
  // "V dražbě nebylo učiněno žádné podání": no bid was made.
  if (result === 'unbidded') return { ...final, outcome: 'no_bid', price: null }
  if (result !== 'awarded' && result !== 'awarded_overbid') {
    throw new Error(`portaldrazeb.cz result: unknown result "${result}"`)
  }
  // Never 'sold': an overbid (předražek) is filed with the bailiff, and the
  // portal keeps showing the hammer price. Only the bailiff's decision, filed
  // among the documents, tells that another price applies.
  if (Object.values(auction.documents ?? {}).some((doc) => doc.document_type === 'resolution_overbid')) {
    return { ...final, outcome: 'awarded', price: null }
  }
  if (auction.currency && auction.currency !== 'CZK') throw new Error('portaldrazeb.cz result: unexpected currency')
  if (!auction.current_price) throw new Error(`portaldrazeb.cz result: no price for ${hash}`)
  const windowEnd = Date.parse(auction.overbid_end_at ?? '')
  if (result === 'awarded_overbid' && Number.isNaN(windowEnd)) {
    throw new Error(`portaldrazeb.cz result: no end of the overbid window for ${hash}`)
  }
  const open = now.getTime() < windowEnd + DECISION_MS
  const firstLook = windowEnd + OVERBID_BUFFER_MS
  const recheckAt = open ? new Date(now.getTime() < firstLook ? firstLook : now.getTime() + DAY_MS) : null
  return { ...final, outcome: 'awarded', price: auction.current_price, ...(recheckAt && { recheckAt }) }
}

export async function fetchResult({ externalId, detailUrl }: { externalId: string; detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'cs,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`portaldrazeb.cz result: HTTP ${res.status}`)
  return parseCzResult(await res.text(), externalId)
}
