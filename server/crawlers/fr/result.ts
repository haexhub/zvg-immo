import { load } from 'cheerio'
import { toAuctionWallClock } from '~/lib/auction-time'
import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'

/** A higher offer (surenchère) may be filed within ten days of the hearing,
 *  longer if the tenth is no working day. */
const SURENCHERE_DAYS = 14

const final = { state: 'final', currency: 'EUR', rental: false } as const

/** What the heading of one lot states. */
function lotResult(heading: string): FetchedResult {
  const amount = heading.match(/^Adjudication ?: ?(\d[\d ]*(?:,\d+)?) ?€$/)?.[1]
  if (amount) return { ...final, outcome: 'awarded', price: Number(amount.replace(/ /g, '').replace(',', '.')) }
  // Nobody bid at the hearing. Not "unsold": the creditor who asked for the
  // sale may be declared the buyer at the starting price.
  if (/^Carence d['’]enchères$/.test(heading)) return { ...final, outcome: 'no_bid_hearing', price: null }
  // No creditor asked for the sale at the hearing, so none was held.
  if (heading === 'Vente non requise') return { ...final, outcome: 'cancelled', price: null }
  if (/^(Report |Résultat d['’]adjudication inconnu$|Mise à prix)/.test(heading)) return { state: 'pending' }
  throw new Error(`licitor.com result: unknown wording "${heading.slice(0, 60)}"`)
}

/** The stored ad page states the result under each of its lots. */
export function parseFrResult(html: string, { externalId, day }: ResultRef, now = new Date()): FetchedResult {
  const $ = load(html)
  const ad = $('.AdContent')
  const headings = ad.find('.AddressBlock .Lot > h3').toArray().map((el) => $(el).text().replace(/\s+/g, ' ').trim())
  const hearing = toAuctionWallClock(ad.find('.Date time').first().attr('datetime'), 'fr')?.slice(0, 10)
  if (ad.find('.Number').first().text().trim() !== externalId || headings.length === 0 || !hearing) {
    throw new Error(`licitor.com result: not the ad page of ${externalId}`)
  }
  const [result, ...others] = headings.map(lotResult)
  if (day && hearing !== day) return { state: 'pending' }
  if (result!.state === 'pending') return result!
  // The stored auction is the whole ad: several lots share a statement only
  // when it names no amount.
  const agree = others.every((other) => other.state === 'final' && other.outcome === result!.outcome)
  if (others.length > 0 && (!agree || result!.outcome === 'awarded')) return { state: 'pending' }
  if (result!.outcome !== 'awarded') return result!
  const recheckAt = new Date(Date.parse(hearing) + SURENCHERE_DAYS * 24 * 60 * 60_000)
  return now < recheckAt ? { ...result!, recheckAt } : result!
}

export async function fetchResult(ref: ResultRef): Promise<FetchedResult> {
  const res = await fetch(ref.detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'fr,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`licitor.com result: HTTP ${res.status}`)
  return parseFrResult(await res.text(), ref)
}
