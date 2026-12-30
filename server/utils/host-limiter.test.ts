import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isSourceRateLimited } from './source-rate-limit'
import { createHostLimiter } from './host-limiter'

const URL_A = 'https://www.example.org/x'
const LIMITS = { 'example.org': { concurrency: 2, gapMs: 100 } }

const reply = (status = 200, headers: Record<string, string> = {}) => new Response(null, { status, headers })

describe('host limiter', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('passes unlisted hosts through untouched', async () => {
    const impl = vi.fn(async () => reply(429))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    await limited('https://other.test/')
    await limited('https://other.test/')
    expect(impl).toHaveBeenCalledTimes(2)
  })

  it('caps parallel requests and spaces their starts', async () => {
    const starts: number[] = []
    let active = 0
    let peak = 0
    const limited = createHostLimiter(LIMITS).wrap(async () => {
      starts.push(Date.now())
      peak = Math.max(peak, ++active)
      await new Promise((resolve) => setTimeout(resolve, 500))
      active--
      return reply()
    })
    const all = Promise.all(Array.from({ length: 5 }, () => limited(URL_A)))
    await vi.runAllTimersAsync()
    await all
    expect(peak).toBe(2)
    expect(starts.slice(1).every((t, i) => t - starts[i]! >= 100)).toBe(true)
  })

  it('waits out a first 429, then stops asking when the host keeps refusing', async () => {
    const impl = vi.fn(async () => reply(429))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    await limited(URL_A)
    const second = limited(URL_A)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(impl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    await second
    expect(impl).toHaveBeenCalledTimes(2)
    await expect(limited(URL_A)).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(2)
  })

  it('honours Retry-After', async () => {
    const impl = vi.fn(async () => reply(429, { 'retry-after': '600' }))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    await limited(URL_A)
    await vi.advanceTimersByTimeAsync(599_000 - 10_000)
    await expect(limited(URL_A)).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(1)
  })

  it('pauses after repeated 403s but not after a single one', async () => {
    let status = 403
    const impl = vi.fn(async () => reply(status))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    const call = async () => { const p = limited(URL_A); p.catch(() => {}); await vi.advanceTimersByTimeAsync(200); return p }
    await call()
    status = 200
    await call()
    status = 403
    for (let i = 0; i < 5; i++) await call()
    await expect(call()).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(7)
  })

  it('gives up waiting when the caller aborts', async () => {
    const limited = createHostLimiter(LIMITS).wrap(async () => reply(429))
    await limited(URL_A)
    const controller = new AbortController()
    const waiting = limited(URL_A, { signal: controller.signal })
    controller.abort(new Error('stop'))
    await expect(waiting).rejects.toThrow('stop')
  })

  it('is recognised through an error wrapping it as cause', async () => {
    const limited = createHostLimiter(LIMITS).wrap(async () => reply(429, { 'retry-after': '600' }))
    await limited(URL_A)
    const err = await limited(URL_A).catch((e: unknown) => new Error('detail 1 failed', { cause: e }))
    expect(isSourceRateLimited(err)).toBe(true)
  })
})
