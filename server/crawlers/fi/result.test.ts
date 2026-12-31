import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseFiResult } from './result'

/** Synthetic, cut down to the fields of the detail API that matter. */
const body = (entry: Record<string, unknown> = {}) => ({
  entry: {
    id: 1000001,
    isExpired: false,
    isCancelled: false,
    fundsAreCanceled: false,
    isEnded: true,
    netAuctionStatus: 'E',
    bidCount: 12,
    highestBid: 1200,
    ...entry,
  },
})
const parse = (entry?: Record<string, unknown>) => parseFiResult(body(entry), '1000001')
const final = { state: 'final', currency: 'EUR', rental: false }

describe('parseFiResult', () => {
  it('reads an approved bid as awarded, not as sold', () => {
    expect(parse({ netAuctionStatus: 'A' })).toEqual({ ...final, outcome: 'awarded', price: 1200 })
    expect(parse({ netAuctionStatus: 'P' })).toEqual({ ...final, outcome: 'awarded', price: 1200 })
  })

  it('reads a sale the portal confirms', () => {
    expect(parse({ netAuctionStatus: 'S' })).toEqual({ ...final, outcome: 'sold', price: 1200 })
  })

  it('reads a rejected highest bid, rounded to cents', () => {
    expect(parse({ netAuctionStatus: 'R', highestBid: 6693.2271 })).toEqual({ ...final, outcome: 'bid_not_sold', price: 6693.23 })
  })

  it('reads an auction nobody bid on', () => {
    expect(parse({ netAuctionStatus: 'N', bidCount: 0, highestBid: null })).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it('reads a cancelled auction', () => {
    expect(parse({ isCancelled: true, netAuctionStatus: 'W', isEnded: false })).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it('waits while bidding runs or the bids are being checked', () => {
    expect(parse({ netAuctionStatus: 'W', isEnded: false })).toEqual({ state: 'pending' })
    expect(parse({ netAuctionStatus: 'E' })).toEqual({ state: 'pending' })
    expect(parse({ netAuctionStatus: 'E', bidCount: 0, highestBid: null })).toEqual({ state: 'pending' })
    expect(parse({ fundsAreCanceled: true, netAuctionStatus: 'A' })).toEqual({ state: 'pending' })
  })

  it('states nothing for an emptied auction', () => {
    expect(parseFiResult({ entry: { id: 1000001, isExpired: true } }, '1000001')).toEqual({ state: 'pending' })
  })

  it('throws for anything that is not this auction or does not add up', () => {
    expect(() => parseFiResult(body(), '1000002')).toThrow('not this auction')
    expect(() => parseFiResult({}, '1000001')).toThrow('not this auction')
    expect(() => parseFiResult(null, '1000001')).toThrow('not this auction')
    expect(() => parse({ netAuctionStatus: 'X' })).toThrow('unknown status')
    expect(() => parse({ netAuctionStatus: undefined })).toThrow('unknown status')
    expect(() => parse({ netAuctionStatus: 'N' })).toThrow('bids')
    expect(() => parse({ netAuctionStatus: 'A', highestBid: 0 })).toThrow('no price')
    expect(() => parse({ netAuctionStatus: 'R', bidCount: 0 })).toThrow('no price')
  })
})

describe('fetchResult', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (res: Response) => {
    const stub = vi.fn().mockResolvedValue(res)
    vi.stubGlobal('fetch', stub)
    return stub
  }

  it('asks the detail API for the auction', async () => {
    const stub = answer(new Response(JSON.stringify(body({ netAuctionStatus: 'A' }))))
    await expect(fetchResult({ externalId: '1000001' })).resolves.toMatchObject({ outcome: 'awarded' })
    expect(stub.mock.calls[0]![0]).toBe('https://huutokaupat.com/api/net-auctions/1000001')
  })

  it('tells rate limiting apart from a removed auction', async () => {
    answer(new Response('', { status: 429 }))
    await expect(fetchResult({ externalId: '1000001' })).rejects.toBeInstanceOf(SourceRateLimitedError)
    answer(new Response('', { status: 404 }))
    await expect(fetchResult({ externalId: '1000001' })).rejects.toThrow('HTTP 404')
  })

  it('does not quote a body it cannot read', async () => {
    answer(new Response('<html>Erika Example</html>'))
    await expect(fetchResult({ externalId: '1000001' })).rejects.toThrow(/^huutokaupat\.com result: unreadable response$/)
  })
})
