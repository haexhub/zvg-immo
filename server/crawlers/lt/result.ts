import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { UA } from './constants'
import { clean, parseLtPrice } from './text'

export function parseLtResult(html: string): FetchedResult {
  const $ = load(html)
  const value = (label: string) => $('li > span.left')
    .filter((_, el) => clean($(el).text()).startsWith(label)).first().siblings('.right')
  const status = clean(value('Būsena').children().first().text())
  // Rent contests ("Nuomos konkursai") share the statuses of sales.
  const rental = /nuomos/i.test(value('Būsena').text())
  // The value cell also holds the bidding form and its scripts, so read the
  // amount from its own element. Only a literal 0 counts as zero: parseLtPrice
  // rounds, which would turn an offer of a few cents into "nobody bid".
  const amount = (label: string) => {
    const text = clean(value(label).find('#maxBid').text())
    return /^0(\s*Eur)?$/.test(text) ? 0 : parseLtPrice(text) || null
  }
  const final = (outcome: 'sold' | 'awarded' | 'bid_not_sold' | 'no_bid' | 'cancelled', price: number | null) =>
    ({ state: 'final', outcome, price, currency: 'EUR', rental }) as const

  if (/^Atšauk/.test(status)) return final('cancelled', null)
  if (/^Įvyk/.test(status)) {
    const price = amount('Kaina už kurią parduotas turtas')
    return price ? final(rental ? 'awarded' : 'sold', price) : { state: 'pending' }
  }
  if (/^Neįvyk/.test(status)) {
    const offer = amount('Didžiausia pasiūlyta kaina')
    if (offer === 0) return final('no_bid', null)
    return offer ? final('bid_not_sold', offer) : { state: 'pending' }
  }
  // Running, announced, or "Baigta" (bidding over, not yet decided).
  return { state: 'pending' }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lt,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`eaukcionai.lt result: HTTP ${res.status}`)
  return parseLtResult(await res.text())
}
