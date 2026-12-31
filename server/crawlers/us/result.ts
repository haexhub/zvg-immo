import { load, type CheerioAPI } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import type { ResultRef } from '../types'
import { US_BASE } from './constants'
import { spacedFetch } from './detail'

const final = { state: 'final', currency: 'USD', rental: false } as const

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The label/value rows of the auction's data table. */
function dataRows($: CheerioAPI): Map<string, string> {
  const rows = new Map<string, string>()
  $('.auction-data-table > table > tbody > tr').each((_i, tr) => {
    const label = $(tr).children('th').first().clone()
    label.find('.tooltip').remove()
    rows.set(clean(label.text()).replace(/:$/, ''), clean($(tr).children('td').first().text()))
  })
  return rows
}

/** "11-16-26 01:36 PM CT" -> "2026-11-16". */
function dayOf(value: string | undefined): string | null {
  const m = value?.match(/^(\d{2})-(\d{2})-(\d{2}) /)
  return m ? `20${m[3]}-${m[1]}-${m[2]}` : null
}

/** What the auction page states. "Sold" is the highest bid: payment and deed
 *  are still to come, so it is an award. A sale "for costs" goes to the
 *  plaintiff without any bid. */
export function parseUsResult(html: string, { externalId, day }: ResultRef): FetchedResult {
  const $ = load(html)
  const rows = dataRows($)
  if (html.match(/var globalAuctionID = (\d+);/)?.[1] !== externalId || rows.size === 0) {
    throw new Error(`bid4assets.com result: not the auction page of ${externalId}`)
  }

  // A running auction "closes", overtime included; only an ended one has "closed".
  if (rows.has('Auction Closes')) return { state: 'pending' }
  const started = dayOf(rows.get('Auction Started'))
  const closed = dayOf(rows.get('Auction Closed'))
  if (!started || !closed) throw new Error(`bid4assets.com result: no auction dates for ${externalId}`)
  // Another round than the stored one: as a try this would end in "not published".
  if (day && (day < started || day > closed)) {
    throw new Error(`bid4assets.com result: ${externalId} was not held on the stored day`)
  }

  // A withdrawn auction has a type instead of a status and bids.
  const withdrawn = rows.get('Auction Type')
  if (withdrawn === 'Stayed') return { ...final, outcome: 'cancelled', price: null }
  // It may still be held, under a new date.
  if (withdrawn === 'Postponed') return { state: 'pending' }

  const status = rows.get('Status') ?? withdrawn ?? ''
  const priceLabel = status === 'Sold' ? 'Winning Bid' : status === 'Sold to Plaintiff' ? 'Final Bid' : null
  if (!priceLabel && status !== 'Sold for Costs' && status !== 'Closed') {
    throw new Error(`bid4assets.com result: unknown status "${status.slice(0, 40)}"`)
  }
  const bids = Number(rows.get('Number of Bids') || NaN)
  if (priceLabel ? !(bids > 0) : bids !== 0) {
    throw new Error(`bid4assets.com result: "${status}" with ${bids} bids for ${externalId}`)
  }
  if (!priceLabel) return { ...final, outcome: status === 'Closed' ? 'no_bid' : 'no_bid_hearing', price: null }

  const amount = rows.get(priceLabel)?.match(/^\$([\d,]+(?:\.\d{2})?)$/)?.[1]
  const price = Number(amount?.replace(/,/g, ''))
  if (!(price > 0)) throw new Error(`bid4assets.com result: no price for ${externalId}`)
  return { ...final, outcome: 'awarded', price }
}

export async function fetchResult(ref: ResultRef): Promise<FetchedResult> {
  const res = await spacedFetch(`${US_BASE}/auction/index/${encodeURIComponent(ref.externalId)}`)
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`bid4assets.com result: HTTP ${res.status}`)
  return parseUsResult(await res.text(), ref)
}
