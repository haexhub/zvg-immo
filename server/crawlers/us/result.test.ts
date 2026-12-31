import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSourceRateLimited } from '~/server/utils/source-rate-limit'
import { fetchResult, parseUsResult } from './result'

/** Synthetic, cut down to the parts of the auction page that are read. */
const page = (rows: [string, string][], id = 1000001) => `<html><body>
  <script>var globalAuctionID = ${id};</script>
  <div class="auction-data-table"><table>${rows
    .map(([label, value]) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`)
    .join('')}</table></div></body></html>`

const tooltip = (label: string) => `<a href="#" class="tooltip_container"><span class="tooltip right">Explains it.</span> <i>${label}</i></a>`

const times: [string, string][] = [
  ['Auction Started:', '11-16-26 10:30 AM CT'],
  ['Auction Closed:', '<span> 11-16-26 01:36 PM CT </span>'],
]

const ended = (status: string, bids: number, extra: [string, string][] = []) =>
  page([['Number of Bids:', String(bids)], ...extra, ['Status:', ` ${status} `], ...times])

const winning: [string, string][] = [
  [tooltip('Winning Bid:'), '$270,000.00'],
  ['<i>Winner:</i>', 'X***0'],
  [tooltip('Minimum Bid:'), '$233,108.00'],
]

const withdrawn = (type: string) => page([['Auction Type:', type], ...times])

const ref = { externalId: '1000001', detailUrl: 'https://www.bid4assets.com/auction/1000001', day: '2026-11-16' }
const final = { state: 'final', currency: 'USD', rental: false }

describe('parseUsResult', () => {
  it('reads the winning bid as an award', () => {
    expect(parseUsResult(ended('Sold', 42, winning), ref)).toEqual({ ...final, outcome: 'awarded', price: 270000 })
  })

  it('reads the final bid of a sale to the plaintiff', () => {
    const html = ended('Sold to Plaintiff', 1, [['Final Bid:', '<span class="final-bid"> $65,000.50 </span>']])
    expect(parseUsResult(html, ref)).toEqual({ ...final, outcome: 'awarded', price: 65000.5 })
  })

  it('reads a sale for costs as a hearing without bids, naming no price', () => {
    const html = ended('Sold for Costs', 0, [[tooltip('Minimum Bid/Upset Price:'), '$426,500.00']])
    expect(parseUsResult(html, ref)).toEqual({ ...final, outcome: 'no_bid_hearing', price: null })
  })

  it('reads a closed auction without bids', () => {
    const html = ended('Closed', 0, [[tooltip('Minimum Bid:'), '$75,000.00']])
    expect(parseUsResult(html, ref)).toEqual({ ...final, outcome: 'no_bid', price: null })
  })

  it('reads a stayed auction as cancelled', () => {
    expect(parseUsResult(withdrawn('Stayed'), ref)).toEqual({ ...final, outcome: 'cancelled', price: null })
  })

  it('waits for a postponed auction', () => {
    expect(parseUsResult(withdrawn('Postponed'), ref)).toEqual({ state: 'pending' })
  })

  it('waits while the auction has not closed, overtime included', () => {
    const html = page([
      ['Number of Bids:', '3'],
      ['Status:', ' Open '],
      ['Auction Started:', '11-16-26 10:30 AM CT'],
      ['Auction Closes:', '11-16-26 01:36 PM CT'],
    ])
    expect(parseUsResult(html, ref)).toEqual({ state: 'pending' })
  })

  it('accepts any day between start and close', () => {
    const html = ended('Sold', 2, winning).replace('11-16-26 01:36', '11-18-26 01:36')
    expect(parseUsResult(html, { ...ref, day: '2026-11-17' })).toMatchObject({ outcome: 'awarded' })
  })

  it('waits when the page is about another date', () => {
    expect(parseUsResult(ended('Sold', 2, winning), { ...ref, day: '2026-12-14' })).toEqual({ state: 'pending' })
    expect(parseUsResult(withdrawn('Stayed'), { ...ref, day: '2026-10-19' })).toEqual({ state: 'pending' })
  })

  it('refuses a page of another auction', () => {
    expect(() => parseUsResult(page([['Status:', 'Sold']], 1000002), ref)).toThrow('not the auction page')
    expect(() => parseUsResult('<html><body>Sign in</body></html>', ref)).toThrow('not the auction page')
  })

  it('refuses a status it does not know', () => {
    expect(() => parseUsResult(ended('Reserve Not Met', 2), ref)).toThrow('unknown status')
    expect(() => parseUsResult(withdrawn('Something'), ref)).toThrow('unknown status')
  })

  it('refuses bids that contradict the status', () => {
    expect(() => parseUsResult(ended('Sold', 0, winning), ref)).toThrow('bids')
    expect(() => parseUsResult(ended('Closed', 2), ref)).toThrow('bids')
    expect(() => parseUsResult(ended('Sold for Costs', 1), ref)).toThrow('bids')
  })

  it('refuses a sale without its price', () => {
    expect(() => parseUsResult(ended('Sold', 2, [[tooltip('Minimum Bid:'), '$5.00']]), ref)).toThrow('price')
  })
})

describe('fetchResult', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const respond = (body: string, status: number) => {
    vi.useFakeTimers()
    const fetch = vi.fn(async () => new Response(body, { status }))
    vi.stubGlobal('fetch', fetch)
    const result = fetchResult(ref).catch((err: unknown) => err)
    return vi.runAllTimersAsync().then(async () => ({ fetch, result: await result }))
  }

  it('reads the auction page', async () => {
    const { fetch, result } = await respond(ended('Sold', 42, winning), 200)
    expect(fetch).toHaveBeenCalledWith('https://www.bid4assets.com/auction/index/1000001', expect.anything())
    expect(result).toMatchObject({ outcome: 'awarded', price: 270000 })
  })

  it('reports a rate limit as such', async () => {
    const { result } = await respond('', 429)
    expect(isSourceRateLimited(result)).toBe(true)
  })

  it('throws on a refused page', async () => {
    const { result } = await respond('', 403)
    expect(result).toBeInstanceOf(Error)
  })
})
