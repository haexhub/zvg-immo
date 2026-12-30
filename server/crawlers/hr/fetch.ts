import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { retryTransient, TransientUpstreamError } from '../transient-retry'
import { HR_BASE, UA } from './constants'

export async function fetchHr(pathOrUrl: string, timeoutMs = 30_000): Promise<string> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${HR_BASE}${pathOrUrl}`
  return retryTransient(async () => {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) })
    throwIfRateLimited(res)
    if (res.status >= 500) throw new TransientUpstreamError(`ponip.fina.hr ${url}: HTTP ${res.status}`)
    if (!res.ok) throw new Error(`ponip.fina.hr ${url}: HTTP ${res.status}`)
    return res.text()
  })
}
