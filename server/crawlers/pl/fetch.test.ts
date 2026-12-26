import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPlListHtml } from './fetch'

const URL = 'https://licytacje.komornik.pl/wyszukiwarka-licytacji?offset=1700'
const answer = (status: number, body = '') => new Response(body, { status })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function run(fetchMock: ReturnType<typeof vi.fn>): Promise<string | Error> {
  vi.stubGlobal('fetch', fetchMock)
  const result = fetchPlListHtml(URL, 'PL list').catch((err: Error) => err)
  await vi.advanceTimersByTimeAsync(5_000)
  return await result
}

describe('fetchPlListHtml', () => {
  it.each([500, 503, 404])('retries a page answered with %i', async (status) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(answer(status)).mockResolvedValueOnce(answer(200, 'page'))

    expect(await run(fetchMock)).toBe('page')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('fails with status and address when the outage lasts', async () => {
    const fetchMock = vi.fn(async () => answer(500))

    expect(await run(fetchMock)).toMatchObject({ message: `PL list fetch failed: 500 ${URL}` })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it.each([403, 429])('does not repeat a request refused with %i', async (status) => {
    const fetchMock = vi.fn(async () => answer(status))

    expect(await run(fetchMock)).toMatchObject({ message: `PL list fetch failed: ${status} ${URL}` })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
