import { retryTransient, TransientUpstreamError } from '../transient-retry'
import { UA } from './constants'

/**
 * HTML of one page of the notice list or the auction search. One failed list
 * page costs the whole Polish crawl, so temporary failures are retried. The
 * portal has answered 404 for a page in the middle of the list; neither path
 * names a record that could really be gone, so a 404 counts as temporary too.
 * 403 and 429 are refusals and are not repeated.
 */
export async function fetchPlListHtml(url: string, label: string): Promise<string> {
  return await retryTransient(async () => {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(30_000),
    })
    const message = `${label} fetch failed: ${res.status} ${url}`
    if (res.status >= 500 || res.status === 404) throw new TransientUpstreamError(message)
    if (!res.ok) throw new Error(message)
    return await res.text()
  })
}
