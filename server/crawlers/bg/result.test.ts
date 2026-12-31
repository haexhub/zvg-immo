import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseZaporiResult } from './result'

const announcement = (over: Record<string, unknown> = {}) => ({
  id: 3626, registrationsCount: 1, cancelled: false, auctionEndDate: '2026-12-28T15:00:00Z', ...over,
})
const entry = (over: Record<string, unknown> = {}) => ({
  announcement: { id: 3626 }, endDate: '2026-12-28T15:00:00Z', completed: true, cancelled: false,
  techProblem: null, currency: 'EUR', startPrice: 644.23, currentPrice: 700, endPrice: 700, ...over,
})
const unpriced = { currentPrice: null, endPrice: null }

const NOW = new Date('2026-12-30T12:00:00Z')
const final = (outcome: string, price: number | null) => ({ state: 'final', outcome, price, currency: 'EUR', rental: false })

describe('parseZaporiResult', () => {
  const parse = (a: ReturnType<typeof announcement> | undefined, entries: ReturnType<typeof entry>[]) =>
    parseZaporiResult(a, entries, NOW)

  it('reads the end price as hammer price', () => {
    expect(parse(announcement(), [entry()])).toEqual(final('awarded', 700))
  })

  it('reports no bid only when nobody registered', () => {
    expect(parse(announcement({ registrationsCount: 0 }), [entry(unpriced)])).toEqual(final('no_bid', null))
  })

  it('states nothing when people registered but there is no price', () => {
    expect(parse(announcement({ registrationsCount: 2 }), [entry(unpriced)])).toEqual({ state: 'pending' })
  })

  it('reports a withdrawn announcement that is no longer listed as cancelled', () => {
    expect(parseZaporiResult(undefined, [], NOW, true)).toEqual(final('cancelled', null))
    expect(parseZaporiResult(undefined, [entry(unpriced)], NOW, true)).toEqual(final('cancelled', null))
    // Withdrawn later, but the auction had ended with a price.
    expect(() => parseZaporiResult(undefined, [entry()], NOW, true)).toThrow('not listed')
  })

  it('does not count a look while bidding is not over', () => {
    const end = '2027-01-02T15:00:00Z'
    expect(() => parse(announcement({ auctionEndDate: end }), [])).toThrow('still running')
    expect(() => parse(announcement(), [entry({ ...unpriced, endDate: end })])).toThrow('still running')
  })

  it('rejects the auction of an earlier date', () => {
    expect(() => parse(announcement({ auctionEndDate: '2027-02-01T15:00:00Z' }), [entry()])).toThrow('earlier date')
  })

  it('throws on anything it does not understand', () => {
    expect(() => parse(undefined, [entry()])).toThrow('not listed')
    expect(() => parse(announcement(), [])).toThrow('not among the past auctions')
    expect(() => parse(announcement(), [entry(), entry()])).toThrow('2 auctions')
    expect(() => parse(announcement(), [entry({ techProblem: 'x' })])).toThrow('technical problem')
    expect(() => parse(announcement(), [entry({ completed: false })])).toThrow('not completed')
    expect(() => parse(announcement(), [entry({ currency: 'BGN' })])).toThrow('currency')
    expect(() => parse(announcement(), [entry({ endPrice: 100 })])).toThrow('end price')
    expect(() => parse(announcement({ registrationsCount: 0 }), [entry()])).toThrow('registrations')
    expect(() => parse(announcement({ registrationsCount: undefined }), [entry(unpriced)])).toThrow('registrations')
    expect(() => parse(announcement(), [entry({ endPrice: null })])).toThrow('end price')
    expect(() => parse(announcement(), [entry({ endPrice: undefined, currentPrice: undefined })])).toThrow('end price')
  })
})

describe('fetchResult', () => {
  const ref = { externalId: '3626', detailUrl: 'https://zapori.mjs.bg/#/announcements/display/3626' }
  const respond = (past: unknown = { totalCount: 1, items: [entry()] }) =>
    vi.fn((url: string) => Promise.resolve(Response.json(url.includes('/auctions/list') ? past : [announcement()])))

  // Every test starts past the lifetime of the lists the one before loaded.
  let clock = NOW.getTime()
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(clock += 3_600_000)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('loads both lists once for several auctions', async () => {
    const fetch = respond()
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 700))
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 700))
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('asks an unlisted announcement singly whether it was withdrawn', async () => {
    const fetch = vi.fn((url: string) => Promise.resolve(Response.json(
      url.includes('/auctions/list') ? { totalCount: 0, items: [] } : url.endsWith('/3626') ? { cancelled: true } : [],
    )))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(ref)).resolves.toEqual(final('cancelled', null))
  })

  it('throws on a cut-off list', async () => {
    vi.stubGlobal('fetch', respond({ totalCount: 2, items: [entry()] }))
    await expect(fetchResult(ref)).rejects.toThrow('incomplete')
  })

  it('throws on an HTTP error and pauses when rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response('', { status: 500 }))))
    await expect(fetchResult(ref)).rejects.toThrow('HTTP 500')
    vi.setSystemTime(clock += 3_600_000)
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response('', { status: 429 }))))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
