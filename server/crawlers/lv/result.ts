import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'

/** "€ 22 100.50" → 22100.5. Unlike parseLvPrice (list prices) keeps the cents. */
function amount(raw: string): number | null {
  const n = Number.parseFloat(raw.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : null
}

export function parseLvResult(html: string): FetchedResult {
  const $ = load(html)
  // A lot that no longer exists is answered with 200. Thrown, so such a page
  // never counts as a try that found nothing.
  if ($('.auction-information').length === 0) throw new Error('izsoles.ta.gov.lv result: not a lot page')
  const row = (label: string) => $('.info-row')
    .filter((_, el) => $(el).find('.info-parameter').text().includes(label)).first()
  const value = (label: string) => row(label).find('.info-value').text()
  // "Nomas tiesību izsole": a lease is auctioned, the price is rent.
  const rental = value('Izsoles veids').includes('Nomas')
  // An interrupted auction keeps showing its last bid, so this comes first.
  if ($('.interrupted-warning').length > 0) {
    return { state: 'final', outcome: 'cancelled', price: null, currency: 'EUR', rental }
  }
  if ($('.auction-finished-information').length === 0) return { state: 'pending' }

  // Thrown: a rebuilt page must not use up the tries and end as 'unknown'.
  if (row('Nosolītā cena').length === 0) throw new Error('izsoles.ta.gov.lv result: no price row')
  // Also labelled "Nosolītā cena (ar PVN)" or "(ar papildu maksājumiem)".
  const price = amount(value('Nosolītā cena'))
  if (price) {
    const inclExtras = /ar PVN|ar papildu/i.test(row('Nosolītā cena').find('.info-parameter').text())
    return { state: 'final', outcome: 'awarded', price, currency: 'EUR', rental, ...(inclExtras && { inclExtras }) }
  }
  // '-' looks the same whether or not anybody bid, so it never means no_bid.
  return { state: 'pending' }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lv,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`izsoles.ta.gov.lv result: HTTP ${res.status}`)
  return parseLvResult(await res.text())
}
