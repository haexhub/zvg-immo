import { SourceRateLimitedError, throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { retryTransient, TransientUpstreamError } from '../transient-retry'
import { UA } from './constants'

/** The register allows only about ten pages in a while and says so with status
 *  200. Its exact rule is unknown, so a refused request waits and asks again. */
const LIMIT_WAITS_MS = [90_000, 90_000, 180_000]


function refuseLimitPage(body: string): void {
  if (body.includes('povolený počet vyhľadávaní')) throw new SourceRateLimitedError('notar.sk: request limit reached')
}

async function request<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  for (let refused = 0; ; refused++) {
    try {
      return await attempt(url, read)
    } catch (err) {
      const wait = LIMIT_WAITS_MS[refused]
      if (!(err instanceof SourceRateLimitedError) || wait === undefined) throw err
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

function attempt<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  return retryTransient(async () => {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) })
    throwIfRateLimited(res)
    if (res.status >= 500) throw new TransientUpstreamError(`notar.sk ${url}: HTTP ${res.status}`)
    if (!res.ok) throw new Error(`notar.sk ${url}: HTTP ${res.status}`)
    return read(res)
  })
}

export const fetchSk = (url: string) => request(url, async (res) => {
  const html = await res.text()
  refuseLimitPage(html)
  return html
})

export const fetchSkPdf = (url: string) => request(url, async (res) => {
  const body = Buffer.from(await res.arrayBuffer())
  if (body.subarray(0, 5).toString() !== '%PDF-') {
    refuseLimitPage(body.toString())
    throw new Error(`notar.sk ${url}: not a PDF`)
  }
  return body
})
