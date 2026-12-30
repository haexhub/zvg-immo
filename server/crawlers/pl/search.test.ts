import { describe, expect, it } from 'vitest'
import type { Auction } from '~/types/auction'
import { applySearchItems, parseSearchHtml } from './search'

// Trimmed Nuxt payload of the auction search: containers reference array indices.
const PAYLOAD = [
  ['ShallowReactive', 1],
  { data: 2 },
  ['ShallowReactive', 3],
  { 'search-items': 4 },
  { items: 5, count: 11 },
  [6],
  { noticeId: 7, estimate: 8, openingValue: 9, mainPhoto: 10 },
  61384,
  23500,
  17625,
  '/9j/4AAQSkZJRgABAQ',
  1,
]
const HTML = `<script type="application/json" id="__NUXT_DATA__">${JSON.stringify(PAYLOAD)}</script>`

const notice = (externalId: string) => ({ externalId, photoCount: 0 }) as Auction

describe('parseSearchHtml', () => {
  it('reads the lots and the total count', () => {
    const { items, count } = parseSearchHtml(HTML)
    expect(count).toBe(1)
    expect(items).toEqual([
      { noticeId: 61384, estimate: 23500, openingValue: 17625, mainPhoto: '/9j/4AAQSkZJRgABAQ' },
    ])
  })

  it('rejects a page without payload', () => {
    expect(() => parseSearchHtml('<title>Strona zablokowana</title>')).toThrow()
  })
})

describe('applySearchItems', () => {
  const lot = { noticeId: 1, estimate: 1600, openingValue: 1200, mainPhoto: '/9j/aaa' }

  it('adds photo and prices to a single-lot notice', () => {
    const a = notice('1')
    applySearchItems([a], [lot])
    expect(a.photoUrls).toEqual(['data:image/jpeg;base64,/9j/aaa'])
    expect(a).toMatchObject({ photoCount: 1, marketValue: 1600, startingBid: 1200, currency: 'PLN' })
  })

  it('names the currency of an opening value without an estimate', () => {
    const auction = { externalId: '1' } as Auction
    applySearchItems([auction], [{ ...lot, estimate: null }])
    expect(auction).toMatchObject({ startingBid: 1200, currency: 'PLN' })
  })

  it('collects the photos of several lots without picking one price', () => {
    const a = notice('1')
    applySearchItems([a], [lot, { ...lot, mainPhoto: '/9j/bbb', estimate: 2500 }])
    expect(a.photoCount).toBe(2)
    expect(a.marketValue).toBeUndefined()
    expect(a.startingBid).toBeUndefined()
  })
})
