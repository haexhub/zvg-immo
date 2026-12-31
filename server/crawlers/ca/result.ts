import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { CA_BASE } from './constants'
import { htmlFetch } from './list'

// Only the property page is read, and it states a result for open listings
// only. Members-only listings show none; the results catalogue behind the
// site's table would name an outcome for them that the site itself withholds.

export async function fetchResult({ detailUrl, day }: Pick<ResultRef, 'detailUrl' | 'day'>): Promise<FetchedResult> {
  if (!detailUrl.startsWith(`${CA_BASE}/property/`)) {
    throw new Error(`ontariotaxsales.ca result: not a property page: ${detailUrl}`)
  }
  const $ = load(await htmlFetch(detailUrl))
  const fail = (reason: string) => new Error(`ontariotaxsales.ca result ${detailUrl}: ${reason}`)
  const closes = $('.prop__meta').text().match(/Closes ([A-Z][a-z]{2} \d{1,2}, \d{4})/)?.[1]
  if (!closes) throw fail('not a property page')
  // A postponed or repeated sale may reuse the page.
  const closingDay = new Date(`${closes} UTC`).toISOString().slice(0, 10)
  if (day && closingDay !== day) throw fail(`the page is about the sale of ${closingDay}`)

  const section = $('.prop-results')
  if (section.length === 0) {
    // Members-only pages and sales without a published result lack it. Its
    // heading elsewhere would mean the markup has changed.
    const heading = $('h2.prop-panel__title').filter((_i, el) => $(el).text().trim() === 'Tax Sale Results')
    if (heading.length > 0) throw fail('result heading outside a known result section')
    return { state: 'pending' }
  }

  const facts = new Map(section.find('.fact').toArray().map((el) => [
    $(el).find('dt').text().trim(),
    $(el).find('dd').text().replace(/\s+/g, ' ').trim(),
  ]))
  const final = { state: 'final', currency: 'CAD', rental: false } as const
  const wording = facts.get('Result') ?? ''
  // Tenders may have arrived and been invalid, so this says nothing about bids.
  if (wording === 'No valid tenders or bids received') return { ...final, outcome: 'not_sold', price: null }
  if (wording === 'Tax sale was cancelled') return { ...final, outcome: 'cancelled', price: null }
  // A new date is to follow.
  if (wording === 'Tax sale was postponed') return { state: 'pending' }
  // The winner still has to pay, so this is the award, not a completed sale.
  if (wording === 'Tax sale successful') {
    const amount = facts.get('Successful bid amount')
    if (amount?.includes('••')) return { ...final, outcome: 'awarded', price: null }
    const price = Number(amount?.match(/^\$([\d,]+(?:\.\d\d)?)$/)?.[1]?.replace(/,/g, ''))
    if (price > 0) return { ...final, outcome: 'awarded', price }
  }
  throw fail(`unreadable result "${wording.slice(0, 60)}"`)
}
