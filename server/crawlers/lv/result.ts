import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { UA } from './constants'
import { parseLvPrice } from './text'

export function parseLvResult(html: string): FetchedResult {
  const $ = load(html)
  // An interrupted auction keeps showing its last bid, so this comes first.
  if ($('.interrupted-warning').length > 0) {
    return { state: 'final', outcome: 'cancelled', price: null, currency: 'EUR' }
  }
  if ($('.auction-finished-information').length === 0) return { state: 'pending' }

  // Also labelled "Nosolītā cena (ar PVN)" or "(ar papildu maksājumiem)".
  const row = $('.info-row').filter((_, el) => $(el).find('.info-parameter').text().includes('Nosolītā cena')).first()
  const price = parseLvPrice(row.find('.info-value').text())
  if (price) return { state: 'final', outcome: 'awarded', price, currency: 'EUR' }
  // '-' looks the same whether or not anybody bid, so it never means no_bid.
  return { state: 'pending' }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lv,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`izsoles.ta.gov.lv result: HTTP ${res.status}`)
  return parseLvResult(await res.text())
}
