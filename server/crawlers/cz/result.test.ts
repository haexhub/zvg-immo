import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseCzResult } from './result'

/** The detail page carries the auction as JSON in an attribute. Synthetic: the
 *  real one also names bidders and bank accounts. */
const page = (auction: object) => `<div data-auction="${JSON.stringify({ hash: 'Ab1cD', currency: null, ...auction })
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`
const NOW = new Date('2026-12-31T12:00:00Z')
const parse = (auction: object) => parseCzResult(page(auction), 'Ab1cD', NOW)

const final = (outcome: string, price: number | null) => ({ state: 'final', outcome, price, currency: 'CZK', rental: false })

afterEach(() => vi.unstubAllGlobals())

describe('parseCzResult', () => {
  it.each(['awarded', 'awarded_overbid'])('reads the hammer price of a lot %s', (status) => {
    const auction = { status: 'finished', current_price: 766000, result: { status }, overbid_end_at: '2026-11-01T00:00:00Z' }
    expect(parse(auction)).toEqual(final('awarded', 766000))
  })

  it('does not claim a sale once the price is paid: an overbid may have replaced it', () => {
    expect(parse({ status: 'paid', current_price: 127334, result: { status: 'awarded' } })).toEqual(final('awarded', 127334))
  })

  const award = { status: 'finished', current_price: 127334, result: { status: 'awarded_overbid' } }

  it('gives the hammer price as provisional while a higher offer (předražek) can still be filed', () => {
    expect(parse({ ...award, overbid_end_at: '2027-01-05T22:59:59.000+00:00' }))
      .toEqual({ ...final('awarded', 127334), recheckAt: new Date('2027-01-05T23:59:59.000Z') })
  })

  it('stays provisional, looked at daily, while the decision on an overbid can still appear', () => {
    expect(parse({ ...award, overbid_end_at: '2026-12-30T22:59:59.000+00:00' }))
      .toEqual({ ...final('awarded', 127334), recheckAt: new Date('2027-01-01T12:00:00.000Z') })
    expect(parse({ ...award, overbid_end_at: '2026-12-17T11:00:00.000+00:00' })).toEqual(final('awarded', 127334))
  })

  it('looks right after a window that closes within a day', () => {
    expect(parse({ ...award, overbid_end_at: '2026-12-31T14:00:00.000+00:00' }))
      .toMatchObject({ recheckAt: new Date('2026-12-31T15:00:00.000Z') })
  })

  it('does not take a missing window as a closed one', () => {
    expect(() => parse(award)).toThrow('overbid window')
    expect(() => parse({ ...award, overbid_end_at: 'soon' })).toThrow('overbid window')
  })

  it('names no price once a decision on a higher offer is published', () => {
    const decided = { ...award, overbid_end_at: '2026-12-30T22:59:59.000+00:00', documents: { a1: { document_type: 'resolution_overbid' } } }
    expect(parse(decided)).toEqual(final('awarded', null))
  })

  it('reports no bid only when the register says so', () => {
    expect(parse({ status: 'finished', current_price: null, bids: [], result: { status: 'unbidded' } })).toEqual(final('no_bid', null))
    expect(parse({ status: 'finished', current_price: null, bids: [], result: null })).toEqual({ state: 'pending' })
  })

  it.each(['cancelled', 'abandoned', 'annulment'])('reports a %s auction as cancelled', (status) => {
    expect(parse({ status, result: null })).toEqual(final('cancelled', null))
  })

  it.each(['upcoming', 'bidding', 'objections', 'drawn', 'deferred', 'draft', 'deleted'])('waits while the auction is %s', (status) => {
    expect(parse({ status, current_price: 100, result: null })).toEqual({ state: 'pending' })
  })

  it('throws on a page without the auction, another auction or unknown statuses', () => {
    expect(() => parseCzResult('<h1>410 Gone</h1>', 'Ab1cD')).toThrow('not an auction page')
    expect(() => parseCzResult('<div data-auction="{broken"></div>', 'Ab1cD')).toThrow('not an auction page')
    expect(() => parseCzResult(page({ status: 'finished' }), 'other')).toThrow('not an auction page')
    expect(() => parse({ status: 'archived' })).toThrow('unknown status')
    expect(() => parse({ status: 'finished', result: { status: 'split' } })).toThrow('unknown result')
  })

  it('throws when an award has no price or another currency', () => {
    expect(() => parse({ status: 'finished', current_price: null, result: { status: 'awarded' } })).toThrow('no price')
    expect(() => parse({ status: 'finished', current_price: 5, currency: 'EUR', result: { status: 'awarded' } })).toThrow('currency')
  })
})

describe('fetchResult', () => {
  const ref = { externalId: 'Ab1cD', detailUrl: 'https://www.portaldrazeb.cz/drazba/x-ab1cd' }

  it('asks the detail page', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(page({ status: 'cancelled' })))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(ref)).resolves.toEqual(final('cancelled', null))
    expect(fetch.mock.calls[0]![0]).toBe(ref.detailUrl)
  })

  it('throws on a removed page and pauses when rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 410 })))
    await expect(fetchResult(ref)).rejects.toThrow('HTTP 410')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
