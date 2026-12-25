import { US_BASE, UA } from './constants'

const FETCH_RETRIES = 2
/** How far ahead the sale calendar of a seller is followed. */
const CALENDAR_DAYS = 180

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Retries transient failures (timeout, network error, 5xx) so a single blip
 *  doesn't zero out a whole channel until the next crawl cycle. 4xx responses
 *  are not retried — they won't succeed on a second attempt. */
export async function htmlFetch(url: string, init: RequestInit = {}): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined
    try {
      res = await fetch(url, {
        ...init,
        headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': UA, ...init.headers },
        signal: AbortSignal.timeout(20_000),
      })
      if (res.ok) return await res.text()
    } catch (err) {
      if (attempt >= FETCH_RETRIES) throw err
    }
    if (res && !res.ok) {
      if (res.status < 500) throw new Error(`bid4assets.com ${url}: HTTP ${res.status}`)
      if (attempt >= FETCH_RETRIES) throw new Error(`bid4assets.com ${url}: HTTP ${res.status}`)
      await res.arrayBuffer().catch(() => {}) // drain body to avoid socket leak on retried 5xx
    }
    await sleep(500 * 2 ** attempt)
  }
}

/** Seller pages without a listings grid that are still a complete answer: no
 *  sale scheduled, or a password-protected storefront with nothing public. */
export function hasNoPublicListings(html: string): boolean {
  return /No auctions are currently scheduled|Authentication Required/i.test(html)
}

/** Some clerks show a sale calendar instead of a grid; each sale day then has
 *  its own listings page. */
export async function fetchCalendarPages(slug: string): Promise<string[]> {
  const day = (offset: number) => `${new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00`
  const body = await htmlFetch(`${US_BASE}/api/storefront/seller/calendar/index?take=200&skip=0&page=1&pageSize=200`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ landingPageUrls: [`/${slug}`], startDate: day(0), endDate: day(CALENDAR_DAYS) }),
  })
  const events = (JSON.parse(body) as { Data?: { SalesDateString?: string; LandingPageUrl?: string }[] }).Data
  if (!Array.isArray(events)) throw new Error(`Bid4Assets calendar of ${slug} has invalid data`)
  const urls = new Set(
    events.map((e) => `${US_BASE}${e.LandingPageUrl}?salesdate=${e.SalesDateString}`),
  )
  const pages: string[] = []
  for (const url of urls) {
    await sleep(400)
    pages.push(await htmlFetch(url))
  }
  return pages
}
