import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseMnvResult } from './result'

/** Cut-down lot page. The box with the heading only exists once bidding is over. */
const page = ({ end = '2026-12-10 21:00', heading = 'Ez az árverés befejeződött.', over = true, bids = 1, best = '47 025 000Ft' as string | null }) => `
  <h2>Árverés alapadatok</h2>
  <table><tr><th>Licit időszak befejezése:</th><td>${end}</td></tr></table>
  ${over
    ? `<table class="monitor-table">
         <tr><th colspan="3">${heading}</th></tr>
         ${best ? `<tr><th>Legjobb ajánlat:</th><td class="bigtext">${best}</td></tr>` : ''}
       </table>
       <div id="bidCountRefresh">${bids}</div><div id="auctionIsOver"></div>`
    : ''}`

const NOW = new Date('2026-12-12T12:00:00Z')
const parse = (options: Parameters<typeof page>[0]) => parseMnvResult(page(options), NOW)
const final = (outcome: string, price: number | null) => ({ state: 'final', outcome, price, currency: 'HUF', rental: false })

afterEach(() => vi.unstubAllGlobals())

describe('parseMnvResult', () => {
  it('reads the highest bid of an ended auction as hammer price', () => {
    expect(parse({})).toEqual(final('awarded', 47_025_000))
  })

  it('reports no bid when the ended auction counts none', () => {
    expect(parse({ bids: 0, best: null })).toEqual(final('no_bid', null))
  })

  it('waits while bidding is not over', () => {
    expect(parse({ over: false, end: '2026-12-12 21:00' })).toEqual({ state: 'pending' })
  })

  it('throws on another page, a rebuilt page or a contradiction', () => {
    expect(() => parseMnvResult('<h1>Elektronikus Aukciós Rendszer</h1>', NOW)).toThrow('not a lot page')
    expect(() => parse({ over: false })).toThrow('no end state')
    expect(() => parse({ heading: 'Az árverés felfüggesztve.' })).toThrow('no end state')
    expect(() => parse({ bids: 2, best: null })).toThrow('bids')
    expect(() => parse({ bids: 0 })).toThrow('bids')
  })
})

describe('fetchResult', () => {
  const ref = { detailUrl: 'https://e-arveres.mnv.hu/index-meghirdetesek-ingatlan.html?.actionId=x&auctionId=1' }

  it('reads the ISO-8859-2 page', async () => {
    // Every Hungarian letter used here has the same byte in Latin-1, except ő.
    const bytes = Buffer.from(page({}).replaceAll('ő', 'õ'), 'latin1')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(bytes)))
    await expect(fetchResult(ref)).resolves.toEqual(final('awarded', 47_025_000))
  })

  it('throws on an HTTP error and pauses when rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })))
    await expect(fetchResult(ref)).rejects.toThrow('HTTP 500')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })))
    await expect(fetchResult(ref)).rejects.toBeInstanceOf(SourceRateLimitedError)
  })
})
