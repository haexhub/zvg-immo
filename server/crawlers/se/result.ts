import type { FetchedResult } from '~/types/auction-result'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { SourcePageGoneError } from '~/server/utils/source-page-gone'
import { extractFact } from './text'

export function parseSeResult(html: string): FetchedResult {
  if (!extractFact(html, 'Arendenummer') && !extractFact(html, 'Kommun')) {
    throw new Error('kronofogden.se result: not an object page')
  }
  // The fact only appears once there is something to tell.
  const status = extractFact(html, 'Status')
  if (!status) return { state: 'pending' }

  const final = { state: 'final', currency: 'SEK', rental: false } as const
  if (/^Utg(år|ått)$/.test(status)) return { ...final, outcome: 'cancelled', price: null }
  // Says nothing about bids: there may have been none, or too low ones.
  if (status === 'Osåld') return { ...final, outcome: 'not_sold', price: null }
  if (status !== 'Såld') throw new Error(`kronofogden.se result: unknown status "${status}"`)

  const price = Number(extractFact(html, 'Slutpris')?.replace(/\s|:-$/g, ''))
  if (!(price > 0)) throw new Error('kronofogden.se result: sold, but no price')
  // The authority still has to accept the bid, and it can be appealed.
  return { ...final, outcome: 'awarded', price }
}

export async function fetchResult({ detailUrl }: { detailUrl: string }): Promise<FetchedResult> {
  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': 'zvg-immo/1.0', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'sv,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  // The portal takes ended lots down after some weeks.
  if (res.status === 404 || res.status === 410) throw new SourcePageGoneError(`kronofogden.se result: HTTP ${res.status}`)
  if (!res.ok) throw new Error(`kronofogden.se result: HTTP ${res.status}`)
  return parseSeResult(await res.text())
}
