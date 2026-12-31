import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourcePageGoneError } from '~/server/utils/source-page-gone'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseSeResult } from './result'

/** Cut-down object page: only the fact box the result is read from. */
const page = (status: string | null, price = '0:-') => `
  ${status ? `<h3 id="h-Status">Status</h3><p class="normal">${status}</p>` : ''}
  <h3 id="h-Kommun">Kommun</h3><p class="normal">Tingsryds kommun</p>
  ${status ? `<h3 id="h-Slutpris">Slutpris</h3><p class="normal">${price}</p>` : ''}
  <h3 id="h-Arendenummer">Ärendenummer</h3><p class="normal">F-1-26</p>`

const final = (outcome: string, price: number | null) => ({ state: 'final', outcome, price, currency: 'SEK', rental: false })

afterEach(() => vi.unstubAllGlobals())

describe('parseSeResult', () => {
  it('reads the final price as hammer price', () => {
    expect(parseSeResult(page('Såld', '652000:-'))).toEqual(final('awarded', 652_000))
    expect(parseSeResult(page('Såld', '1 837 000:-'))).toEqual(final('awarded', 1_837_000))
  })

  it.each(['Utgår', 'Utgått'])('reports "%s" as cancelled', (status) => {
    expect(parseSeResult(page(status))).toEqual(final('cancelled', null))
  })

  it('reports an unsold lot without saying anything about bids', () => {
    expect(parseSeResult(page('Osåld'))).toEqual(final('not_sold', null))
  })

  it('waits while the page states no status', () => {
    expect(parseSeResult(page(null))).toEqual({ state: 'pending' })
  })

  it('throws on another page, an unknown status or a sale without a price', () => {
    expect(() => parseSeResult('<h1>Auktionstorget</h1>')).toThrow('not an object page')
    expect(() => parseSeResult(page('Vilande'))).toThrow('unknown status')
    expect(() => parseSeResult(page('Såld'))).toThrow('no price')
  })
})

describe('fetchResult', () => {
  const ref = { detailUrl: 'https://auktionstorget.kronofogden.se/1.html' }

  it('reads the object page', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(page('Såld', '355000:-')))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 355_000))
    expect(fetch.mock.calls[0]![0]).toBe(ref.detailUrl)
  })

  it('throws on a removed page and pauses when rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourcePageGoneError)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
