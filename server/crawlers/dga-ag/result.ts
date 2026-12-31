import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'
import { DIIA_BASE_URL } from './diia'

// Only the online lots (prefix I, sold on diia.de) can be read. The other
// houses of the group state no day per lot, so they are never due for a look.

const ENDED_URL = `${DIIA_BASE_URL}/?thema=auctions&page=objectListEnded&loadObjectType=estate`
const OFFSET_FIELD = 'sectionsObjectListEnded_estate::pagerOffset'
const PAGE_SIZE = 20
const MAX_PAGES = 30
/** Lots of one auction share its pages, so a run asks each only once. */
const PAGE_TTL_MS = 60 * 60_000
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

const squash = (value: string) => value.replace(/\s+/g, ' ').trim()

interface Lot {
  zip: string
  ended: boolean
  status: string
  price: string
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>()

function cached<T>(key: string, read: () => Promise<T>): Promise<T> {
  let hit = cache.get(key)
  if (!hit || Date.now() - hit.at >= PAGE_TTL_MS) {
    hit = { at: Date.now(), value: read() }
    cache.set(key, hit)
    hit.value.catch(() => cache.delete(key))
  }
  return hit.value as Promise<T>
}

async function request(url: string, cookie = '', body?: URLSearchParams) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Accept: 'text/html', 'Accept-Language': 'de-DE,de;q=0.9', 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) },
    body,
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`diia.de result ${url}: HTTP ${res.status}`)
  return { res, $: load(await res.text()) }
}

/** Auction days ("YYYY-MM-DD") and their numbers, of the ended auctions diia.de still lists. */
async function endedAuctions(): Promise<{ day: string; id: string }[]> {
  const { $ } = await request(ENDED_URL)
  return $('select[name="a_searchData::auctionId__searchSelectAuctionId"] option').toArray().flatMap((el) => {
    const [, day, month, year] = squash($(el).text()).match(/^Auktion am (\d{2})\. (\S+) (\d{4})$/) ?? []
    const index = MONTHS.indexOf(month ?? '') + 1
    const id = $(el).attr('value')
    return index && id ? [{ day: `${year}-${String(index).padStart(2, '0')}-${day}`, id }] : []
  })
}

function readRows($: ReturnType<typeof load>, into: Map<string, Lot>): void {
  $('li.object-list-item').each((_i, el) => {
    const $el = $(el)
    into.set(squash($el.find('.all-copy').first().text()), {
      zip: squash($el.find('.postal-code').first().text()),
      ended: $el.find('div').toArray().some((div) => squash($(div).text()) === 'Beendet'),
      status: squash($el.find('span[onclick*="Biethistorie"]').first().text()),
      price: squash($el.find('.bidValue').first().text()),
    })
  })
}

/** All lots of an auction. Further pages are only served to a form post within
 *  the session of the first one. */
async function auctionLots(id: string): Promise<Map<string, Lot>> {
  const url = `${DIIA_BASE_URL}/?thema=auctions&page=${id}_objectList&loadObjectType=estate`
  const { res, $: first } = await request(url)
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const token = first('input[name="csrfToken"]').first().attr('value') ?? ''
  const lots = new Map<string, Lot>()
  let $ = first
  readRows($, lots)
  for (let offset = PAGE_SIZE; offset < PAGE_SIZE * MAX_PAGES; offset += PAGE_SIZE) {
    const more = $('.paginator a').toArray()
      .some((a) => Number($(a).attr('onclick')?.match(/pagerOffset', value:(\d+)/)?.[1]) >= offset)
    if (!more) return lots
    const body = new URLSearchParams({ csrfToken: decodeURIComponent(token), 'data::auction::auction_id': id, [OFFSET_FIELD]: String(offset) })
    const known = lots.size
    $ = (await request(url, cookie, body)).$
    readRows($, lots)
    // The first page again: the session or the form is no longer accepted.
    if (lots.size === known) break
  }
  throw new Error(`diia.de result: incomplete lot list of auction ${id}`)
}

function readLot({ status, price }: Lot): FetchedResult {
  const final = { state: 'final', currency: 'EUR', rental: false } as const
  if (status === 'Ohne Gebot') return { ...final, outcome: 'no_bid', price: null }
  // Offered again: the list no longer says how the auction went.
  if (status === 'Neu freigegeben') return { state: 'pending' }
  const amount = price.match(/^([\d.]+(?:,\d+)?) EUR Höchstgebot$/)?.[1]
  const value = Number(amount?.replace(/\./g, '').replace(',', '.'))
  // "Zugeschlagen" is the fall of the hammer, not a completed sale.
  if (/^\d+ Gebote? - Zugeschlagen$/.test(status) && value > 0) return { ...final, outcome: 'awarded', price: value }
  throw new Error(`diia.de result: unknown wording "${status.slice(0, 60)}" "${price.slice(0, 40)}"`)
}

export async function fetchResult({ externalId, day, address }: ResultRef): Promise<FetchedResult> {
  // I27-01-003 is lot 0003 of the auction diia.de held on that day.
  const number = externalId.match(/^I\d{2}-\d{2}-(\d{3})$/)?.[1]
  const zip = address?.match(/\b\d{5}\b/)?.[0]
  if (!number || !day || !zip) {
    throw new Error(`diia.de result: ${externalId} is not an online lot with a day and a postcode`)
  }
  const auction = (await cached('ended', endedAuctions)).find((a) => a.day === day)
  if (!auction) throw new Error(`diia.de result: no listed auction on ${day}`)
  const lot = (await cached(auction.id, () => auctionLots(auction.id))).get(`${auction.id}-0${number}`)
  // The postcode proves that the lot numbers belong to the same object.
  if (!lot || !lot.ended || lot.zip !== zip) {
    throw new Error(`diia.de result: no ended lot of ${externalId} in auction ${auction.id}`)
  }
  return readLot(lot)
}
