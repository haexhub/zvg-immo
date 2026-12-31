import type { FetchedResult } from '~/types/auction-result'
import { CALLED_OFF, noticeUrl, RESULT } from './constants'
import { readSkDocument } from './detail'
import { parseSkResult } from './facts'
import { fetchSk } from './fetch'
import { parseSkNotice, type SkNotice } from './notice'

export async function fetchResult({ detailUrl }: { externalId: string; detailUrl: string }): Promise<FetchedResult> {
  const announcement = parseSkNotice(await fetchSk(detailUrl))
  const day = announcement.opensAt.slice(0, 10)
  const followUps: SkNotice[] = []
  for (const id of announcement.related) {
    const notice = parseSkNotice(await fetchSk(noticeUrl(id)))
    // A repeated auction is related too, with notices about another day.
    if (notice.opensAt.startsWith(day)) followUps.push(notice)
  }

  if (followUps.some((n) => CALLED_OFF.test(n.type))) {
    return { state: 'final', outcome: 'cancelled', price: null, currency: 'EUR', rental: false }
  }
  const url = followUps.find((n) => RESULT.test(n.type))?.documents[0]?.url
  if (!url) return { state: 'pending' }
  const text = await readSkDocument(url)
  if (text == null) throw new Error(`notar.sk result: unreadable document ${url}`)
  return parseSkResult(text)
}
