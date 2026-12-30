import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import { fetchResult, parseLvResult } from './result'

const page = (name: string) => readFileSync(new URL(`./fixtures/result-${name}.html`, import.meta.url), 'utf8')

const ended = (rows = '') => `<section class="auction-information">
<div class="auction-finished-information">Izsole noslēgusies 01.01.2026 13:00!</div>${rows}</section>`
const row = (label: string, value: string) =>
  `<div class="info-row"><div class="info-parameter">${label} :</div><div class="info-value">${value}</div></div>`

afterEach(() => vi.unstubAllGlobals())

describe('parseLvResult', () => {
  it('reads the winning bid of an ended auction', () => {
    expect(parseLvResult(page('awarded')))
      .toEqual({ state: 'final', outcome: 'awarded', price: 10800, currency: 'EUR', rental: false })
  })

  it.each(['Nosolītā cena (ar PVN)', 'Nosolītā cena (ar papildu maksājumiem)'])('marks the price labelled "%s" as including extras', (label) => {
    expect(parseLvResult(ended(row(label, '€ 133.10')))).toMatchObject({ outcome: 'awarded', price: 133.1, inclExtras: true })
  })

  it('does not mark a plain winning bid', () => {
    expect(parseLvResult(page('awarded'))).not.toHaveProperty('inclExtras')
  })

  it('marks the winning bid of a rent auction', () => {
    expect(parseLvResult(page('rental')))
      .toEqual({ state: 'final', outcome: 'awarded', price: 255.08, currency: 'EUR', rental: true, inclExtras: true })
  })

  it('marks an interrupted rent auction', () => {
    const html = page('rental').replace('auction-finished-information', 'interrupted-warning')

    expect(parseLvResult(html)).toMatchObject({ outcome: 'cancelled', rental: true })
  })

  it('leaves "-" open, because the page does not say that nobody bid', () => {
    expect(parseLvResult(page('dash'))).toEqual({ state: 'pending' })
  })

  it('reports an interrupted auction as cancelled, even when it still shows a price', () => {
    expect(parseLvResult(page('cancelled')))
      .toEqual({ state: 'final', outcome: 'cancelled', price: null, currency: 'EUR', rental: false })
  })

  it('stays open while the auction runs', () => {
    expect(parseLvResult(page('open'))).toEqual({ state: 'pending' })
  })

  it('ignores a price while the page shows no end banner', () => {
    expect(parseLvResult(page('awarded').replace(/<div class="auction-finished-information">[^<]*<\/div>/, '')))
      .toEqual({ state: 'pending' })
  })

  it('fails on an ended lot without a price row', () => {
    expect(() => parseLvResult(ended())).toThrow('no price row')
  })

  // The portal answers 200 with such a page for a lot that no longer exists.
  it('throws on a page that is not a lot page', () => {
    expect(() => parseLvResult('<div class="search-no-results">Nekas netika atrasts</div>'))
      .toThrow('not a lot page')
  })
})

describe('fetchResult', () => {
  const ref = { detailUrl: 'https://izsoles.ta.gov.lv/izsole/00000000-0000-0000-0000-000000000000' }

  it('parses the stored detail page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(page('awarded')))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchResult(ref)).resolves.toMatchObject({ outcome: 'awarded', price: 10800 })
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
