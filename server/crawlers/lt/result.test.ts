import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseLtResult } from './result'

const page = (name: string) => readFileSync(new URL(`./fixtures/result-${name}.html`, import.meta.url), 'utf8')

const block = (status: string, label: string, amount: string) => `<ul>
  <li><span class="left">${label}</span><div class="right"><span id="maxBid">${amount}</span></div></li>
  <li><span class="left">Būsena:</span><span class="right"><span>${status}</span></span></li>
</ul>`

afterEach(() => vi.unstubAllGlobals())

describe('parseLtResult', () => {
  it('reads the sale price', () => {
    expect(parseLtResult(page('sold'))).toEqual({ state: 'final', outcome: 'sold', price: 2340, currency: 'EUR', rental: false })
  })

  it('treats a highest offer of 0 as no bid', () => {
    expect(parseLtResult(page('no-bid'))).toEqual({ state: 'final', outcome: 'no_bid', price: null, currency: 'EUR', rental: false })
  })

  it('keeps the offer of an unsuccessful auction', () => {
    expect(parseLtResult(page('bid-not-sold')))
      .toEqual({ state: 'final', outcome: 'bid_not_sold', price: 3385, currency: 'EUR', rental: false })
  })

  it('reports a revoked auction as cancelled, without its offer', () => {
    expect(parseLtResult(page('cancelled')))
      .toEqual({ state: 'final', outcome: 'cancelled', price: null, currency: 'EUR', rental: false })
  })

  it('marks a rent contest and calls its winner awarded, not sold', () => {
    expect(parseLtResult(page('rental')))
      .toEqual({ state: 'final', outcome: 'awarded', price: 250, currency: 'EUR', rental: true })
  })

  it.each([
    ['0', 'no_bid', null],
    ['12 Eur', 'bid_not_sold', 12],
  ])('marks a failed rent contest with an offer of "%s"', (amount, outcome, price) => {
    const html = block('Neįvykęs', 'Didžiausia pasiūlyta kaina:', amount)
      .replace('<span>Neįvykęs</span>', '<span>Neįvykęs</span><span>Nuomos konkursai</span>')

    expect(parseLtResult(html)).toEqual({ state: 'final', outcome, price, currency: 'EUR', rental: true })
  })

  it('stays open while the auction runs, although the offer is still 0', () => {
    expect(parseLtResult(page('open'))).toEqual({ state: 'pending' })
  })

  it('stays open while the portal only says the bidding is over', () => {
    expect(parseLtResult(block('Baigtas', 'Didžiausia pasiūlyta kaina:', '1 260 Eur'))).toEqual({ state: 'pending' })
  })

  it.each([
    ['Neįvykęs', 'Didžiausia pasiūlyta kaina:', ''],
    ['Neįvykęs', 'Didžiausia pasiūlyta kaina:', '-'],
    ['Įvykęs', 'Kaina už kurią parduotas turtas:', ''],
  ])('never reads %s with %s "%s" as no bid or as a sale', (status, label, amount) => {
    expect(parseLtResult(block(status, label, amount))).toEqual({ state: 'pending' })
  })

  it.each([
    ['0,40 Eur', 0.4],
    ['2 606,58 Eur', 2606.58],
  ])('keeps the cents of "%s"', (amount, price) => {
    expect(parseLtResult(block('Neįvykęs', 'Didžiausia pasiūlyta kaina:', amount)))
      .toMatchObject({ outcome: 'bid_not_sold', price })
  })

  it('never reads a missing price row as no bid', () => {
    expect(() => parseLtResult('<ul><li><span class="left">Būsena:</span><span class="right"><span>Neįvykęs</span></span></li></ul>'))
      .toThrow('no amount')
  })

  it('does not take the offer row of a held auction for a sale', () => {
    expect(() => parseLtResult(block('Įvykęs', 'Didžiausia pasiūlyta kaina:', '0'))).toThrow('no amount')
  })
})

describe('parseLtResult on a page that is not a lot', () => {
  it.each([
    ['an error page', '<h1>Klaida</h1>'],
    ['a list page', '<ul class="bid_list"><li><span class="left">Pabaiga:</span></li></ul>'],
  ])('throws on %s instead of reporting an open result', (_name, html) => {
    expect(() => parseLtResult(html)).toThrow('not a lot page')
  })
})

describe('fetchResult', () => {
  const ref = { detailUrl: 'https://www.eaukcionai.lt/evs/pages/auction.do?id=1&number=2' }

  it('parses the stored detail page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(page('sold')))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'sold', price: 2340 })
    expect(fetchMock.mock.calls[0]![0]).toBe(ref.detailUrl)
  })

  it('throws on an HTTP error instead of reporting an open result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))

    await expect(fetchResult(ref)).rejects.toThrow('HTTP 503')
  })
  it.each([
    ['429', new Response('', { status: 429 })],
    ['503 with Retry-After', new Response('', { status: 503, headers: { 'Retry-After': '120' } })],
  ])('reports %s as rate limiting, not as a failure of this lot', async (_, response) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
