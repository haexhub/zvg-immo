import { fetch as undiciFetch } from 'undici'
import type { FetchedResult } from '~/types/auction-result'
import { hostLimiter } from '~/server/utils/host-limiter'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { eLeiloesAgent } from './agent'
import { LIST_PATH, PT_BASE, UA } from './constants'

// Node's global fetch is wrapped by the server plugin; undici's needs it here.
const fetch = hostLimiter.wrap(undiciFetch)

/** Only these fields are read: the same JSON carries the names and contacts of
 *  the debtors and the enforcement agent, which must never be stored or logged. */
interface PtEventoState {
  id?: number
  referencia?: string
  cancelado?: boolean
  /** Stays false while late bids keep moving the end back. */
  terminado?: boolean
  /** Highest bid, 0 before the first one. */
  lanceAtual?: number | null
  /** Lowest amount at which the property can be sold (85 % of the base value). */
  valorMinimo?: number | null
}

/** Read as the portal's own result list reads an event: cancelled, else 0 is
 *  "sem licitações", else below the minimum is "com licitações inferiores ao
 *  valor mínimo" (FAQ 23: registered but not accepted), else "melhor
 *  proponente". */
export function parsePtResult(body: unknown, ref: { externalId: string; referencia: string }): FetchedResult {
  const item = (body as { item?: PtEventoState } | null)?.item
  if (!item || String(item.id) !== ref.externalId || item.referencia !== ref.referencia) {
    throw new Error(`e-leiloes.pt result: not this auction (${ref.referencia})`)
  }
  const { cancelado, terminado, lanceAtual, valorMinimo } = item
  if (typeof cancelado !== 'boolean' || typeof terminado !== 'boolean') {
    throw new Error(`e-leiloes.pt result: no state for ${ref.referencia}`)
  }

  const final = { state: 'final', currency: 'EUR', rental: false } as const
  if (cancelado) return { ...final, outcome: 'cancelled', price: null }
  if (!terminado) return { state: 'pending' }
  if (typeof lanceAtual !== 'number' || lanceAtual < 0) {
    throw new Error(`e-leiloes.pt result: no highest bid for ${ref.referencia}`)
  }
  if (lanceAtual === 0) return { ...final, outcome: 'no_bid', price: null }
  if (!valorMinimo) throw new Error(`e-leiloes.pt result: no minimum value for ${ref.referencia}`)
  // Never 'sold': the price still has to be paid, and a right of preference or
  // the settled debt can stop the sale (portal rules).
  return { ...final, outcome: lanceAtual < valorMinimo ? 'bid_not_sold' : 'awarded', price: lanceAtual }
}

export async function fetchResult({ externalId, detailUrl }: { externalId: string; detailUrl: string }): Promise<FetchedResult> {
  const referencia = detailUrl.split('/evento/')[1]
  if (!referencia) throw new Error(`e-leiloes.pt result: no referencia for ${externalId}`)
  const res = await fetch(`${PT_BASE}${LIST_PATH}${encodeURIComponent(referencia)}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
    dispatcher: eLeiloesAgent,
  })
  throwIfRateLimited(res as unknown as Response)
  if (!res.ok) throw new Error(`e-leiloes.pt result ${referencia}: HTTP ${res.status}`)
  // Not rethrown: a JSON error message quotes the body.
  const body: unknown = await res.json().catch(() => null)
  if (body === null) throw new Error('e-leiloes.pt result: unreadable response')
  return parsePtResult(body, { externalId, referencia })
}
