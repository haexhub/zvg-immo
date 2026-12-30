import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { retryTransient, TransientUpstreamError } from '../transient-retry'
import { HR_BASE, UA } from './constants'

/** The page whose cookies the status interface accepts. */
const SESSION_PAGE = '/pregled/nadmetanja-u-tijeku'
/** How the register answers a request without a valid session. */
const SESSION_EXPIRED = 409

async function request(url: string, timeoutMs: number, cookie?: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) },
    signal: AbortSignal.timeout(timeoutMs),
  })
  throwIfRateLimited(res)
  if (res.status >= 500) throw new TransientUpstreamError(`ponip.fina.hr ${url}: HTTP ${res.status}`)
  if (!res.ok && res.status !== SESSION_EXPIRED) throw new Error(`ponip.fina.hr ${url}: HTTP ${res.status}`)
  return res
}

export async function fetchHr(pathOrUrl: string, timeoutMs = 30_000): Promise<string> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${HR_BASE}${pathOrUrl}`
  return retryTransient(async () => (await request(url, timeoutMs)).text())
}

let session: string | null = null

async function openSession(): Promise<string> {
  const res = await request(`${HR_BASE}${SESSION_PAGE}`, 30_000)
  await res.body?.cancel()
  return res.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ')
}

/** Status of one bidding round as the register's own pages poll it. */
export async function fetchHrRound(roundId: string): Promise<string> {
  const url = `${HR_BASE}/get/drazba/info?idsNdmt=${encodeURIComponent(roundId)}`
  return retryTransient(async () => {
    let res = await request(url, 30_000, session ??= await openSession())
    if (res.status === SESSION_EXPIRED) res = await request(url, 30_000, session = await openSession())
    if (!res.ok) throw new Error(`ponip.fina.hr ${url}: HTTP ${res.status}`)
    return res.text()
  })
}
