import { throwIfRateLimited } from '~/server/utils/source-rate-limit'
import { retryTransient, TransientUpstreamError } from '../../transient-retry'
import { UA } from '../constants'

export const fetchOv = (url: string) => retryTransient(async () => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) })
  throwIfRateLimited(res)
  if (res.status >= 500) throw new TransientUpstreamError(`Obchodný vestník ${url}: HTTP ${res.status}`)
  if (!res.ok) throw new Error(`Obchodný vestník ${url}: HTTP ${res.status}`)
  return res.text()
})
