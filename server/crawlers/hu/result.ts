import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { UA } from './constants'
import { clean, decodeIso8859_2 } from './text'

export function parseMnvResult(html: string, now = new Date()): FetchedResult {
  const $ = load(html)
  const end = $('th').filter((_, el) => clean($(el).text()) === 'Licit időszak befejezése:').first()
    .next('td').text().match(/(\d{4}-\d{2}-\d{2})/)?.[1]
  if (!end) throw new Error('e-arveres.mnv.hu result: not a lot page')

  const box = $('table.monitor-table')
  const over = $('#auctionIsOver').length > 0 && /Ez az árverés befejeződött/.test(box.text())
  if (!over) {
    // Bidding can be extended past the end date. A page that still shows no
    // end state two days later is not the page this reads.
    if (now.getTime() - Date.parse(end) > 2 * 86_400_000) {
      throw new Error(`e-arveres.mnv.hu result: no end state for an auction that ended ${end}`)
    }
    return { state: 'pending' }
  }

  const bids = Number.parseInt($('#bidCountRefresh').text(), 10)
  const label = box.find('th').filter((_, el) => clean($(el).text()) === 'Legjobb ajánlat:')
  const price = Number(label.next('td').text().replace(/\s|Ft/g, ''))
  const final = { state: 'final', currency: 'HUF', rental: false } as const
  // The portal's own bid count: nobody bid.
  if (bids === 0 && label.length === 0) return { ...final, outcome: 'no_bid', price: null }
  // The highest bid still has to be announced, and the next bidders can step in.
  if (bids > 0 && price > 0) return { ...final, outcome: 'awarded', price }
  throw new Error('e-arveres.mnv.hu result: bids and highest bid do not match')
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'hu,de;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`e-arveres.mnv.hu result: HTTP ${res.status}`)
  return parseMnvResult(decodeIso8859_2(await res.arrayBuffer()))
}
