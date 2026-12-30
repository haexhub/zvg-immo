import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'
import { clean } from './text'

export function parseLtResult(html: string): FetchedResult {
  const $ = load(html)
  const value = (label: string) => $('li > span.left')
    .filter((_, el) => clean($(el).text()).startsWith(label)).first().siblings('.right')
  const status = clean(value('Būsena').children().first().text())
  // Thrown, so an error or list page never counts as a try that found nothing.
  if (!status) throw new Error('eaukcionai.lt result: not a lot page')
  // Rent contests ("Nuomos konkursai") share the statuses of sales.
  const rental = /nuomos/i.test(value('Būsena').text())
  // The value cell also holds the bidding form and its scripts, so read the
  // amount from its own element. Unlike parseLtPrice (list prices) this keeps
  // the cents, so an offer of a few cents never turns into "nobody bid".
  const amount = (label: string) => {
    const element = value(label).find('#maxBid')
    // Thrown: a rebuilt page must not use up the tries and end as 'unknown'.
    if (element.length === 0) throw new Error(`eaukcionai.lt result: no amount for "${label}"`)
    const text = element.text().replace(/\s|Eur/g, '')
    return /^\d+([.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : null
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
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`eaukcionai.lt result: HTTP ${res.status}`)
  return parseLtResult(await res.text())
}
