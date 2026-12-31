import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchSk, fetchSkPdf } from './fetch'
import { SK_LIMIT_PAGE } from './test-fixtures'

const answer = (body: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

describe('notar.sk requests', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Runs a request to its end, past every wait. */
  async function settled<T>(request: Promise<T>): Promise<T> {
    request.catch(() => undefined)
    await vi.runAllTimersAsync()
    return request
  }

  it('waits out the limit and asks again', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => new Response(++calls < 3 ? SK_LIMIT_PAGE : 'obsah')))
    expect(await settled(fetchSk('https://www.notar.sk/drazby/'))).toBe('obsah')
    expect(calls).toBe(3)
  })

  // Answered with status 200, on result pages, notices and documents alike.
  it.each([fetchSk, fetchSkPdf])('never takes the limit page for content (%o)', async (request) => {
    answer(SK_LIMIT_PAGE)
    await expect(settled(request('https://www.notar.sk/drazby/'))).rejects.toThrow(SourceRateLimitedError)
  })

  it('returns a document only when it is a PDF', async () => {
    answer('<html>Stránka sa nenašla</html>')
    await expect(fetchSkPdf('https://www.notar.sk/listina/')).rejects.toThrow(/not a PDF/)
  })
})
