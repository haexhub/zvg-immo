import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { GB_BASE, GB_ONLINE_BASE, UA } from './constants'
import { onlineFetch } from './detail'

/** A year of online results of one branch is about 15 pages. */
const MAX_PAGES = 20
/** Lots of one auction share the result pages, so a run asks each only once. */
const PAGE_TTL_MS = 60 * 60_000

const squash = (value: string) => value.replace(/\s+/g, ' ').trim()
/** "15/12/2026" → "2026-12-15". */
const isoDay = (value: string | undefined) => value?.replace(/^(\d{2})\/(\d{2})\/(\d{4}).*$/, '$3-$2-$1') ?? null

interface Lot {
  branch: string
  /** Null while bidding has not ended. */
  ended: string | null
  /** Contracts are exchanged when the bidding ends. */
  unconditional: boolean
}

/** The lot's own page names its branch and end date, but not the outcome: its
 *  "Sold" ribbon is an unfilled template. */
export function parseGbLotPage(html: string, externalId: string): Lot {
  const $ = load(html)
  const facts = $('.lot-highlights li').toArray().map((el) => squash($(el).text()))
  const branch = $('a[rel="home"]').toArray()
    .map((el) => $(el).attr('href')?.match(/^https:\/\/www\.auctionhouse\.co\.uk\/([a-z]+)\/?$/)?.[1])
    .find(Boolean)
  const id = html.match(/\/lot\/viewing-times\/(\d+)/)?.[1]
  if (!branch || id !== externalId || facts.length === 0) {
    throw new Error(`auctionhouse.co.uk result: not the lot page of ${externalId}`)
  }
  return {
    branch,
    ended: isoDay(facts.map((fact) => fact.match(/^Auction Ended (\d{2}\/\d{2}\/\d{4})$/)?.[1]).find(Boolean)),
    unconditional: facts.includes('For Sale By Unconditional Online Auction'),
  }
}

interface Row {
  id: string
  day: string | null
  result: string
}

/** A branch's past online auctions, newest first. */
export function parseGbPastPage(html: string): Row[] {
  const $ = load(html)
  const heading = $('h3').filter((_, el) => squash($(el).text()).startsWith('Past online auction results')).first()
  if (heading.length === 0) throw new Error('auctionhouse.co.uk result: not a past auctions page')
  return $('tr').toArray().flatMap((tr) => {
    const id = $(tr).find('a[href*="/lot/redirect/"]').attr('href')?.match(/\/lot\/redirect\/(\d+)$/)?.[1]
    if (!id) return []
    const cells = $(tr).children('td').toArray().map((td) => squash($(td).text()))
    return [{ id, day: isoDay(cells[3]), result: cells[5] ?? '' }]
  })
}

function readWording(wording: string, unconditional: boolean): FetchedResult {
  const final = { state: 'final', currency: 'GBP', rental: false } as const
  const [, label, amount] = wording.match(/^(Sold for|Last Bid): £([\d,]+(?:\.\d+)?)$/) ?? []
  const price = Number(amount?.replace(/,/g, ''))
  // Without immediate exchange the winner has only reserved the property.
  if (label === 'Sold for' && price > 0) return { ...final, outcome: unconditional ? 'sold' : 'awarded', price }
  // Not a sale: the list says "Sold for" where the lot was sold.
  if (label === 'Last Bid' && price > 0) return { ...final, outcome: 'highest_bid', price }
  if (wording === 'No Bids') return { ...final, outcome: 'no_bid', price: null }
  if (wording === 'Sold Prior' || wording === 'Sold After') return { ...final, outcome: 'sold', price: null }
  if (wording === 'Withdrawn') return { ...final, outcome: 'cancelled', price: null }
  if (wording === 'Postponed' || wording === '') return { state: 'pending' }
  throw new Error(`auctionhouse.co.uk result: unknown wording "${wording.slice(0, 60)}"`)
}

async function readPage(res: Response): Promise<string> {
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`auctionhouse.co.uk result ${res.url}: HTTP ${res.status}`)
  return res.text()
}

const pageCache = new Map<string, { at: number; rows: Row[] }>()

async function pastRows(branch: string, page: number): Promise<Row[]> {
  const url = `${GB_BASE}/${branch}/auction/past-auctions?page=${page}`
  const cached = pageCache.get(url)
  if (cached && Date.now() - cached.at < PAGE_TTL_MS) return cached.rows
  const rows = parseGbPastPage(await readPage(await fetch(url, {
    headers: { Accept: 'text/html', 'Accept-Language': 'en-GB,en;q=0.9', 'User-Agent': UA },
    signal: AbortSignal.timeout(20_000),
  })))
  pageCache.set(url, { at: Date.now(), rows })
  return rows
}

export async function fetchResult({ externalId, detailUrl, day }: ResultRef): Promise<FetchedResult> {
  // Results of room auctions are only in an embedded page of another host,
  // whose robots.txt disallows everything. Failing keeps them without a note:
  // "not published" would be untrue.
  if (!detailUrl.startsWith(`${GB_ONLINE_BASE}/lot/redirect/`)) {
    throw new Error('auctionhouse.co.uk result: the outcome of this lot is not readable')
  }
  const lot = parseGbLotPage(await readPage(await onlineFetch(detailUrl)), externalId)
  // No result page was read: as a try this would end in "not published".
  if (!lot.ended || (day && lot.ended !== day)) {
    throw new Error(`auctionhouse.co.uk result: lot ${externalId} has not ended on the stored day`)
  }

  for (let page = 1; page <= MAX_PAGES; page++) {
    const rows = await pastRows(lot.branch, page)
    const row = rows.find((r) => r.id === externalId && r.day === lot.ended)
    if (row) return readWording(row.result, lot.unconditional)
    if (rows.every((r) => r.day !== null && r.day < lot.ended!)) break
  }
  return { state: 'pending' }
}
