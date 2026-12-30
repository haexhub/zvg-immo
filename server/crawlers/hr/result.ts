import type { FetchedResult } from '~/types/auction-result'
import { fetchHrRound } from './fetch'

/** `statusNdmt` as the register's page script labels it: ended and completed;
 *  interrupted, suspended and postponed. Everything else is still open. */
const ENDED = new Set([2, 10])
const STOPPED = new Set([6, 7, 8, 9])

interface RoundStatus {
  idNdmt?: number | null
  statusNdmt?: number
  trenutnaCijena?: number | null
  noBids?: boolean
}

export function parseHrRound(body: string, roundId: string): FetchedResult {
  let round: RoundStatus | null = null
  try {
    round = JSON.parse(body) as RoundStatus
  } catch {
    // Reported below.
  }
  if (round?.idNdmt !== Number(roundId) || typeof round.statusNdmt !== 'number') {
    throw new Error(`ponip.fina.hr result: no status for round ${roundId}`)
  }

  const final = { state: 'final', currency: 'EUR', rental: false } as const
  if (STOPPED.has(round.statusNdmt)) return { ...final, outcome: 'cancelled', price: null }
  if (!ENDED.has(round.statusNdmt)) return { state: 'pending' }

  const price = round.trenutnaCijena
  if (typeof price !== 'number') throw new Error(`ponip.fina.hr result: no price for ended round ${roundId}`)
  // The register calls the amount not binding: the court still has to decide.
  if (price > 0) return { ...final, outcome: 'awarded', price }
  return round.noBids ? { ...final, outcome: 'no_bid', price: null } : { state: 'pending' }
}

export async function fetchResult({ externalId }: { externalId: string }): Promise<FetchedResult> {
  return parseHrRound(await fetchHrRound(externalId), externalId)
}
