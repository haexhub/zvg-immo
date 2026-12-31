import type { FetchedResult } from '~/types/auction-result'
import type { ResultRef } from '../types'
import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { AGI_API_BASE, UA } from './constants'
import { pickTerminIso } from './text'

/** esito.ID. 0 is "Sconosciuto", 3 "Rinviata". */
const OPEN = new Set([0, 3])
/** 1 "Aggiudicata" is an award, never proof of a sale. 2 "Non Aggiudicata"
 *  ended without one, whether or not there were offers. 8 "Deserta" is, in the
 *  portal's words, not held for lack of participants. 4 "Sospesa",
 *  5 "Estinta" and 10 "Revocata" were called off. */
const OUTCOMES = {
  1: 'awarded',
  2: 'not_sold',
  4: 'cancelled',
  5: 'cancelled',
  8: 'no_bid',
  10: 'cancelled',
} as const

/** Only these fields are read: the same JSON carries free texts and case data
 *  that may name people, which must never be stored or logged. */
interface AgiLotState {
  idLotto?: number
  dataVendita?: string | null
  dataFineGara?: string | null
  dataUdienza?: string | null
  prezzoAggiudicazione?: number | null
  esito?: { ID?: number } | null
}

export function parseAgiResult(body: unknown, { externalId, day }: ResultRef): FetchedResult {
  const lot = Array.isArray(body)
    ? (body as AgiLotState[]).find((entry) => String(entry?.idLotto) === externalId)
    : undefined
  const esito = lot?.esito?.ID
  if (!lot || esito === undefined) throw new Error(`astegiudiziarie.it result: no state for lot ${externalId}`)

  const date = pickTerminIso(lot.dataVendita ?? null, lot.dataFineGara ?? null, lot.dataUdienza ?? null)
  if (day && date?.slice(0, 10) !== day) return { state: 'pending' }
  if (OPEN.has(esito)) return { state: 'pending' }
  if (!Object.hasOwn(OUTCOMES, esito)) throw new Error(`astegiudiziarie.it result: unknown esito ${Number(esito)}`)

  const outcome = OUTCOMES[esito as keyof typeof OUTCOMES]
  const price = outcome === 'awarded' && lot.prezzoAggiudicazione ? lot.prezzoAggiudicazione : null
  return { state: 'final', outcome, price, currency: 'EUR', rental: false }
}

/** One request and no session: the endpoint answers without the cookie the
 *  crawl uses, and leaves unknown ids out. */
export async function fetchResult(ref: ResultRef): Promise<FetchedResult> {
  const res = await fetch(`${AGI_API_BASE}/search/Data`, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify([Number(ref.externalId)]),
    signal: AbortSignal.timeout(20_000),
  })
  throwIfRateLimited(res)
  if (!res.ok) throw new Error(`astegiudiziarie.it result: HTTP ${res.status}`)
  // Not rethrown: a JSON error message quotes the body.
  const body: unknown = await res.json().catch(() => null)
  if (body === null) throw new Error('astegiudiziarie.it result: unreadable response')
  return parseAgiResult(body, ref)
}
