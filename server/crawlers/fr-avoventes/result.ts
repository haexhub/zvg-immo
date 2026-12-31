import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { AV_BASE, UA } from './constants'
import { parseEurAmount, parseFrDateTime } from './list'

/** A higher offer (surenchère) may be filed within ten days of the hearing,
 *  longer if the tenth is no working day. */
const SURENCHERE_DAYS = 14

/** Stays under the old headline once a higher offer is filed; the site drops
 *  the accent of "surenchère". */
const OVERBID_FILED = /surench[eè]re d[eé]pos[eé]e/i

const final = { state: 'final', currency: 'EUR', rental: false } as const

/** An ad that sells several lots states only one result. Numbered
 *  copropriété lots are no sale lots. */
const SEVERAL_LOTS = /\ben (?:deux|trois|quatre|cinq|six|[2-9]) lots\b(?! de (?:la )?copropriété)/i

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

function unreadable(externalId: string, reason: string): never {
  throw new Error(`avoventes.fr result of ${externalId}: ${reason}`)
}

/** The stored lot page states the result in its sale box. */
export function parseAvResult(html: string, { externalId, day }: ResultRef, now = new Date()): FetchedResult {
  const $ = load(html)
  const box = $('.card').filter((_i, el) => $(el).find('strong:contains("Mise à prix")').length > 0).first()
  const labelled = (label: RegExp) => box.find('strong').filter((_i, el) => label.test(clean($(el).text()))).first().parent()
  const sale = clean(labelled(/^Vente$/).text()).replace(/^Vente\s*/, '')
  if ($('link[rel="canonical"]').attr('href') !== `${AV_BASE}/enchere/${externalId}` || !sale) {
    throw new Error(`avoventes.fr result: not the ad page of ${externalId}`)
  }
  // The text of the block itself, without the labels and boxes inside it.
  const line = clean(labelled(/^Adjudication ?:$/).contents().filter((_i, el) => el.type === 'text').text())
  const headline = clean(box.find('h2').text())
  const price = parseEurAmount(headline.match(/^Adjugé à ([\d\s.,]+€)$/)?.[1])
  if (headline && price === null) unreadable(externalId, `unknown headline "${headline.slice(0, 60)}"`)
  const noBids = /^ENCHÈRES DÉSERTES$/i.test(line)
  const postponed = /^VENTE REPORTÉE$/i.test(line)
  if (line && !noBids && !postponed) unreadable(externalId, `unknown wording "${line.slice(0, 60)}"`)

  // A sale that was not held shows its status in place of the date.
  if (/^Vente (?:non requise|retirée|reportée)$/i.test(sale)) {
    if (price !== null || noBids) unreadable(externalId, 'a result for a sale that was not held')
    return /reportée$/i.test(sale) ? { state: 'pending' } : { ...final, outcome: 'cancelled', price: null }
  }
  const hearing = parseFrDateTime(sale)?.slice(0, 10)
  if (!hearing) unreadable(externalId, `unknown status "${sale.slice(0, 60)}"`)
  if (day && hearing !== day) unreadable(externalId, `the page is about the hearing of ${hearing}`)
  if (postponed || (price === null && !noBids)) return { state: 'pending' }

  const title = clean($('h1').first().text())
  if (SEVERAL_LOTS.test(`${title} ${$('.font-light.mb-4').first().text()}`)) {
    unreadable(externalId, 'one result for several lots')
  }
  const overbid = OVERBID_FILED.test(clean(box.text()))
  const startingBid = parseEurAmount(labelled(/^Mise à prix/).find('span').first().text())
  if (noBids) {
    if (overbid) unreadable(externalId, 'no bids, but a higher offer')
    // Without a bid the creditor is the buyer at the starting price.
    if (price !== null && price !== startingBid) unreadable(externalId, 'no bids, but another price')
    // Not "unsold": see above.
    return { ...final, outcome: 'no_bid_hearing', price: null }
  }
  const after = (from: number) => new Date(from + SURENCHERE_DAYS * 24 * 60 * 60_000)
  // The price is void, a new sale follows: provisional for as long as that is said.
  if (overbid) return { ...final, outcome: 'awarded', price, recheckAt: after(now.getTime()) }
  // A surenchère sale starts at the higher offer, so it cannot end below it.
  if (/surench/i.test(title) && (startingBid === null || price! < startingBid)) {
    unreadable(externalId, 'a price below the surenchère offer')
  }
  const awarded = { ...final, outcome: 'awarded', price } as const
  const recheckAt = after(Date.parse(hearing))
  return now < recheckAt ? { ...awarded, recheckAt } : awarded
}

export async function fetchResult(ref: ResultRef): Promise<FetchedResult> {
  const res = await fetch(ref.detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'fr,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`avoventes.fr result: HTTP ${res.status}`)
  return parseAvResult(await res.text(), ref)
}
