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

  it('turns a refusal served as a page into a 429, so no caller reads it as content', async () => {
    const page = (body: string, type: string) => new Response(body, { headers: { 'content-type': type } })
    const answers = [page('<html>Too many</html>', 'text/html; charset=UTF-8'), page('%PDF-1.4 Too many', 'application/pdf')]
    const limiter = createHostLimiter({ 'example.org': { concurrency: 1, gapMs: 0, refusalNotice: 'Too many' } })
    const limited = limiter.wrap(async () => answers.shift()!)

    const refused = await limited(URL_A)
    expect(refused.status).toBe(429)
    expect(await refused.text()).toContain('Too many')

    const next = limited(URL_A)
    await vi.advanceTimersByTimeAsync(10_000)
    const document = await next
    expect(document.status).toBe(200)
    expect(await document.text()).toBe('%PDF-1.4 Too many')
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

  it('waits out the first 429s, then stops asking when the host keeps refusing', async () => {
    const impl = vi.fn(async () => reply(429))
    const limiter = createHostLimiter(LIMITS)
    const limited = limiter.wrap(impl)
    await limited(URL_A)
    for (let n = 2; n <= 4; n++) {
      const next = limited(URL_A)
      await vi.advanceTimersByTimeAsync(9_000)
      expect(impl).toHaveBeenCalledTimes(n - 1)
      await vi.advanceTimersByTimeAsync(1_000)
      await next
    }
    expect(limiter.isPaused(URL_A)).toBe(true)
    await expect(limited(URL_A)).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(4)
  })

  it('honours Retry-After', async () => {
    const impl = vi.fn(async () => reply(429, { 'retry-after': '600' }))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    await limited(URL_A)
    await vi.advanceTimersByTimeAsync(599_000 - 10_000)
    await expect(limited(URL_A)).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(1)
  })

  it('pauses only after ten different URLs answer 403 in a row', async () => {
    let status = 403
    const impl = vi.fn(async () => reply(status))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    const call = async (path: string) => {
      const p = limited(`https://example.org/${path}`)
      p.catch(() => {})
      await vi.advanceTimersByTimeAsync(200)
      return p
    }
    for (let i = 0; i < 12; i++) await call('same')
    status = 404
    await call('gone')
    status = 403
    for (let i = 0; i < 10; i++) await call(`doc${i}`)
    await expect(call('next')).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).toHaveBeenCalledTimes(23)
  })

  async function forbidTenUrls(limited: (input: string) => Promise<Response>, round: number) {
    for (let i = 0; i < 10; i++) {
      const call = limited(`https://example.org/${round}-${i}`)
      await vi.advanceTimersByTimeAsync(200)
      await call
    }
  }

  it('doubles the 403 pause while the host keeps refusing, until it answers again', async () => {
    let status = 403
    const limiter = createHostLimiter(LIMITS)
    const limited = limiter.wrap(async (_input: string) => reply(status))
    const remainingMin = () => Math.round((limiter.pausedUntil('example.org') - Date.now()) / 60_000)

    await forbidTenUrls(limited, 1)
    expect(remainingMin()).toBe(30)
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    await forbidTenUrls(limited, 2)
    expect(remainingMin()).toBe(60)

    await vi.advanceTimersByTimeAsync(60 * 60_000)
    status = 200
    await limited(URL_A)
    status = 403
    await vi.advanceTimersByTimeAsync(200)
    await forbidTenUrls(limited, 3)
    expect(remainingMin()).toBe(30)
  })

  it('carries a pause and its level over to a new process', async () => {
    const before = createHostLimiter(LIMITS)
    const onChange = vi.fn()
    before.onChange(onChange)
    await forbidTenUrls(before.wrap(async (_input: string) => reply(403)), 1)
    before.notePause('other.test', 60_000)
    expect(onChange).toHaveBeenCalledTimes(2)

    const impl = vi.fn(async (_input: string) => reply(403))
    const after = createHostLimiter(LIMITS)
    after.restore(before.snapshot())
    const limited = after.wrap(impl)
    await expect(limited(URL_A)).rejects.toSatisfy(isSourceRateLimited)
    expect(impl).not.toHaveBeenCalled()
    expect(after.pausedUntil('other.test')).toBeGreaterThan(Date.now())

    await vi.advanceTimersByTimeAsync(30 * 60_000)
    await forbidTenUrls(limited, 2)
    expect(Math.round((after.pausedUntil('example.org') - Date.now()) / 60_000)).toBe(60)
    expect(after.snapshot()).not.toHaveProperty('other.test')
  })

  it('does not queue a request that is already aborted', async () => {
    const impl = vi.fn(() => new Promise<Response>(() => {}))
    const limited = createHostLimiter(LIMITS).wrap(impl)
    void limited(URL_A)
    void limited(URL_A)
    await expect(limited(URL_A, { signal: AbortSignal.abort(new Error('gone')) })).rejects.toThrow('gone')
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
