import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const PAGE = '<div class="notice-template-wrapper"></div>'
const ok = async () => new Response(PAGE)
const url = (n: number) => `https://licytacje.komornik.pl/notice/${n}`

let fetchPlDetailHtml: typeof import('./detail-fetch').fetchPlDetailHtml
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  fetchMock = vi.fn(ok)
  vi.stubGlobal('fetch', fetchMock)
  ;({ fetchPlDetailHtml } = await import('./detail-fetch'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The page, or the name and message of the error, for `count` calls at once. */
async function load(count: number, first = 0): Promise<string[]> {
  const results = Promise.all(Array.from({ length: count }, (_, n) =>
    fetchPlDetailHtml(url(first + n)).catch((err: Error) => `${err.name}: ${err.message}`)))
  await vi.advanceTimersByTimeAsync(60_000)
  return await results
}

describe('fetchPlDetailHtml', () => {
  it('keeps two requests in flight and pauses before the next one', async () => {
    const answers: Array<() => void> = []
    fetchMock.mockImplementation(() => new Promise((resolve) => {
      answers.push(() => resolve(new Response(PAGE)))
    }))
    const all = Promise.all([1, 2, 3, 4].map((n) => fetchPlDetailHtml(url(n))))

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    answers[0]!()
    await vi.advanceTimersByTimeAsync(499)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    answers[1]!()
    answers[2]!()
    await vi.advanceTimersByTimeAsync(500)
    answers[3]!()
    expect(await all).toEqual([PAGE, PAGE, PAGE, PAGE])
  })

  it.each([403, 429])('stops asking after a single %i and asks again half an hour later', async (status) => {
    fetchMock.mockResolvedValueOnce(new Response('', { status }))

    expect(await load(1)).toEqual([expect.stringMatching(`^SourceRateLimitedError: .*HTTP ${status}`)])
    expect(await load(3)).toEqual(Array(3).fill(expect.stringMatching('^SourceRateLimitedError')))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(await load(1)).toEqual([PAGE])
  })

  it.each([
    ['dropped connections', async () => { throw new TypeError('fetch failed') }],
    ['server errors', async () => new Response('', { status: 503 })],
    ['pages that are no notice', async () => new Response('<div>Access denied</div>')],
  ])('treats a series of %s as a refusal', async (_case, answer) => {
    fetchMock.mockImplementation(answer)

    const results = await load(10)

    expect(results.slice(0, 4).join()).not.toContain('SourceRateLimitedError')
    expect(results.slice(6)).toEqual(Array(4).fill(expect.stringMatching('^SourceRateLimitedError')))
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(6)
  })

  it.each([
    ['server errors', 500, 5],
    ['a page answered with 403', 403, 1],
  ])('gets past %s that already stopped an earlier run', async (_case, status, broken) => {
    fetchMock.mockImplementation(async (address: string) =>
      Number(address.split('/').pop()) < broken ? new Response('', { status }) : new Response(PAGE))

    expect((await load(10)).at(-1)).toMatch(/^SourceRateLimitedError/)
    await vi.advanceTimersByTimeAsync(30 * 60_000)

    expect((await load(10)).slice(broken)).toEqual(Array(10 - broken).fill(PAGE))
  })

  it.each([403, 503])('keeps the requests per run bounded while %i lasts', async (status) => {
    fetchMock.mockImplementation(async () => new Response('', { status }))
    for (let run = 0; run < 30; run++) {
      fetchMock.mockClear()
      await load(40)
      expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(21)
      await vi.advanceTimersByTimeAsync(30 * 60_000)
    }
  })

  it('returns the unexpected page that completes the series', async () => {
    fetchMock.mockImplementation(async () => new Response('<div>Access denied</div>'))
    const pages = []
    for (let n = 0; n < 5; n++) {
      pages.push(await Promise.all([fetchPlDetailHtml(url(n)), vi.advanceTimersByTimeAsync(1_000)]))
    }

    expect(pages.map(([page]) => page)).toEqual(Array(5).fill('<div>Access denied</div>'))
    await expect(fetchPlDetailHtml(url(5))).rejects.toThrow(`unexpected page for ${url(4)}`)
  })

  it('carries on after single failures', async () => {
    for (let round = 0; round < 6; round++) {
      fetchMock.mockImplementationOnce(async () => new Response('', { status: 500 }))
      expect(await load(2, round * 2)).toEqual([expect.stringContaining('PL detail fetch failed: 500'), PAGE])
    }
  })

  it('does not take removed notices for a refusal', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 404 }))

    expect(await load(8)).toEqual(Array(8).fill(expect.stringContaining('PL detail fetch failed: 404')))
  })
})
