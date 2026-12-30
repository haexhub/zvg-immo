import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { toAuctionWallClock } from '~/lib/auction-time'
import { COUNTRY } from './constants'
import { fetchHr } from './fetch'

/** The register keeps showing the last bid of a stopped sale and says so only
 *  in a remark. */
const STOPPED = /Postupak je (?:odgođen|prekinut|obustavljen)/i

export function parseHrResult(html: string, now: string): FetchedResult {
  const $ = load(html)
  const rowValue = (label: string) => $('.row')
    .filter((_, el) => $(el).children().first().text().trim() === label)
    .map((_, el) => $(el).children().eq(1).text().trim()).get()

  const bid = $('#trenutna-cijena span').first().text()
  const end = /(\d{2})\.(\d{2})\.(\d{4})\.\s+(\d{2}:\d{2}:\d{2})/.exec(rowValue('Datum i vrijeme završetka nadmetanja')[0] ?? '')
  if (!bid || !end) throw new Error('ponip.fina.hr result: not a lot page')

  const final = { state: 'final', currency: 'EUR', rental: false } as const
  if (rowValue('Napomena').some((note) => STOPPED.test(note))) return { ...final, outcome: 'cancelled', price: null }
  const [, day, month, year, time] = end
  if (now < `${year}-${month}-${day}T${time}`) return { state: 'pending' }

  const price = Number.parseFloat(bid.replace(/[^\d,]/g, '').replace(',', '.'))
  if (!Number.isFinite(price)) throw new Error(`ponip.fina.hr result: unreadable bid "${bid}"`)
  // The register calls the amount not binding: the court still has to decide.
  return price > 0 ? { ...final, outcome: 'awarded', price } : { ...final, outcome: 'no_bid', price: null }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const now = toAuctionWallClock(new Date().toISOString(), COUNTRY)!
  return parseHrResult(await fetchHr(detailUrl), now)
}
