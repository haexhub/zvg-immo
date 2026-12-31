import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { BG_API_BASE, UA } from './constants'

/** What the anonymous "past auctions" tab of /auctions loads. No paging is
 *  needed: the whole archive (about 1,400 entries) comes in one answer. */
const PAST_URL = `${BG_API_BASE}/auctions/list?currentUser=false&status=3&pageIndex=0&pageSize=10000`
const ANNOUNCEMENTS_URL = `${BG_API_BASE}/announcements`
/** One results run reads both lists once. */
const LISTS_TTL_MS = 10 * 60_000

/** Only the announcement list counts registrations: the single announcement
 *  and the past auctions report 0 where the list has 1 or more. */
interface Announcement {
  id: number
  registrationsCount?: number
  cancelled: boolean
  auctionEndDate: string
}

interface PastAuction {
  announcement: { id: number }
  endDate: string
  completed: boolean
  cancelled: boolean
  techProblem: string | null
  currency: string
  startPrice: number
  currentPrice?: number | null
  endPrice?: number | null
}

export function parseZaporiResult(
  announcement: Announcement | undefined,
  entries: PastAuction[],
  now = new Date(),
  /** The announcement list leaves withdrawn ones out; asked singly, they say so. */
  withdrawn = false,
): FetchedResult {
  const fail = (reason: string) => new Error(`zapori.mjs.bg result: ${reason}`)
  const final = (outcome: 'awarded' | 'no_bid' | 'cancelled', price: number | null = null) =>
    ({ state: 'final', outcome, price, currency: 'EUR', rental: false }) as const
  const running = (end: string) => Date.parse(end) > now.getTime()

  // Thrown rather than 'pending': looks during the bidding, which takes about a
  // week from the stored start date, must not use up the tries.
  const stillRunning = () => fail('bidding still running')

  if (!announcement) {
    // A withdrawn announcement can still have an auction that ran to a price.
    if (withdrawn && !entries.some((e) => typeof e.endPrice === 'number')) return final('cancelled')
    throw fail('announcement not listed')
  }
  if (announcement.cancelled) return final('cancelled')
  const [entry] = entries
  if (!entry) {
    if (running(announcement.auctionEndDate)) throw stillRunning()
    throw fail('not among the past auctions')
  }
  if (entries.length > 1) throw fail(`${entries.length} auctions for one announcement`)
  if (entry.cancelled) return final('cancelled')
  if (entry.techProblem) throw fail('stopped by a technical problem')
  if (running(entry.endDate)) throw stillRunning()
  // Bidding can only be extended, so an earlier end belongs to an earlier date.
  if (Date.parse(entry.endDate) < Date.parse(announcement.auctionEndDate)) throw fail('auction of an earlier date')
  if (!entry.completed) throw fail('past but not completed')
  if (entry.currency !== 'EUR') throw fail(`unexpected currency ${entry.currency}`)

  const registrations = announcement.registrationsCount
  if (!Number.isInteger(registrations)) throw fail('no registrations count')
  const { endPrice, currentPrice, startPrice } = entry
  if (typeof endPrice === 'number') {
    if (!(startPrice > 0 && endPrice >= startPrice)) throw fail(`end price ${endPrice} below start ${startPrice}`)
    if (registrations === 0) throw fail('end price without registrations')
    return final('awarded', endPrice)
  }
  if (endPrice !== null || currentPrice !== null) throw fail('unclear end price')
  // Only registered participants can bid. With registrations an empty price
  // alone does not say that nobody did.
  return registrations === 0 ? final('no_bid') : { state: 'pending' }
}

interface Lists {
  announcements: Map<number, Announcement>
  past: Map<number, PastAuction[]>
}

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': UA },
    signal: AbortSignal.timeout(60_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`zapori.mjs.bg result: HTTP ${res.status}`)
  return res.json()
}

async function loadLists(): Promise<Lists> {
  const listed = (await getJson(ANNOUNCEMENTS_URL)) as Announcement[]
  const { items, totalCount } = (await getJson(PAST_URL, { method: 'POST', body: '{}' })) as
    { items: PastAuction[]; totalCount: number }
  if (items.length !== totalCount) throw new Error('zapori.mjs.bg result: past auctions incomplete')

  // Copies only what is read: both answers also carry names and addresses.
  const announcements = new Map(listed.map(({ id, registrationsCount, cancelled, auctionEndDate }) =>
    [id, { id, registrationsCount, cancelled, auctionEndDate }]))
  const past = new Map<number, PastAuction[]>()
  for (const { announcement: { id }, endDate, completed, cancelled, techProblem, currency, startPrice, currentPrice, endPrice } of items) {
    const entry = { announcement: { id }, endDate, completed, cancelled, techProblem, currency, startPrice, currentPrice, endPrice }
    past.set(id, [...past.get(id) ?? [], entry])
  }
  return { announcements, past }
}

/** A failed load is kept as well, so one run does not ask again per auction. */
let cached: { at: number; lists: Promise<Lists> } | undefined

export async function fetchResult({ externalId }: Pick<ResultRef, 'externalId'>): Promise<FetchedResult> {
  if (!cached || Date.now() - cached.at >= LISTS_TTL_MS) cached = { at: Date.now(), lists: loadLists() }
  const { announcements, past } = await cached.lists
  const id = Number(externalId)
  const announcement = announcements.get(id)
  // Only the flag is read: the single answer counts no registrations.
  const withdrawn = !announcement
    && ((await getJson(`${ANNOUNCEMENTS_URL}/${id}`)) as { cancelled?: unknown }).cancelled === true
  return parseZaporiResult(announcement, past.get(id) ?? [], new Date(), withdrawn)
}
