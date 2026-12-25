import { describe, expect, it } from 'vitest'
import { extractPhotos, mapItem, parseAuctionDate, parseStatedRooms } from './list'

describe('parseAuctionDate', () => {
  it('parses a two-digit hour', () => {
    expect(parseAuctionDate('17.08.2026, 13.30')).toEqual({
      iso: '2026-08-17T13:30:00',
      label: '17.08.2026, 13:30 Uhr',
    })
  })

  it('parses a single-digit hour (morning slots) and pads it', () => {
    expect(parseAuctionDate('19.08.2026, 9.30')).toEqual({
      iso: '2026-08-19T09:30:00',
      label: '19.08.2026, 09:30 Uhr',
    })
  })

  it('returns nulls for missing or unparseable input', () => {
    expect(parseAuctionDate(null)).toEqual({ iso: null, label: null })
    expect(parseAuctionDate(undefined)).toEqual({ iso: null, label: null })
    expect(parseAuctionDate('efter aftale')).toEqual({ iso: null, label: null })
  })
})

const UPLOADS = 'https://www.tvangsauktioner.dk/wp-content/uploads/2026/12'
const RELATED = `<div class="image-wrapper"><img src="${UPLOADS}/other-768x576.jpg"></div>`

describe('extractPhotos', () => {
  it('takes the largest rendition of the single-image gallery and skips related cards', () => {
    const html = `<section id="a" class="gallery-block "><div class="image-wrapper">
      <img width="640" src="${UPLOADS}/a-640.jpg" srcset="${UPLOADS}/a-640.jpg 640w, ${UPLOADS}/a.jpg 2000w">
      </div></section>${RELATED}`
    expect(extractPhotos(html)).toEqual([`${UPLOADS}/a.jpg`])
  })

  it('reads lazy-loaded slides from their data attributes', () => {
    const html = `<section class="gallery-block "><img class="perfmatters-lazy" src="data:image/svg+xml,%3Csvg%3E"
      data-src="${UPLOADS}/c-1024x576.jpg" data-srcset="${UPLOADS}/c-1024x576.jpg 1024w, ${UPLOADS}/c.jpg 1600w"></section>`
    expect(extractPhotos(html)).toEqual([`${UPLOADS}/c.jpg`])
  })

  it('reads every slide of a slider gallery', () => {
    const slide = (n: string) => `<div class="swiper-slide"><img src="${UPLOADS}/${n}.jpg"></div>`
    const html = `<section class="gallery-block "><div class="swiper-wrapper">${slide('a')}${slide('b')}</div></section>${RELATED}`
    expect(extractPhotos(html)).toEqual([`${UPLOADS}/a.jpg`, `${UPLOADS}/b.jpg`])
  })
})

describe('mapItem sizes', () => {
  const detail = { authority: null, caseNumber: null, description: null, pdfUrl: null, photos: [] }
  const item = (type: string, residence: string, reason: string) => ({
    property_link: 'https://www.tvangsauktioner.dk/tvangsauktion/1/',
    type: [{ name: type }],
    content: { residence, reason },
  })

  it('uses the structured living and plot sizes', () => {
    const a = mapItem(item('Villa', '81 m²', '1.000 m²'), detail, 'dk-tvangsauktioner')
    expect([a.sourceLivingAreaSqm, a.sourceLandAreaSqm]).toEqual([81, 1000])
  })

  it('leaves zero sizes and the shared plot of a flat empty', () => {
    const a = mapItem(item('Ejerlejlighed', '0 m²', '2.335 m²'), detail, 'dk-tvangsauktioner')
    expect([a.sourceLivingAreaSqm, a.sourceLandAreaSqm]).toEqual([null, null])
  })
})

describe('parseStatedRooms', () => {
  it('reads the room count of the whole dwelling only', () => {
    expect(parseStatedRooms('Boligen er i BBR registreret med 5 værelser, 1 badeværelse.')).toBe(5)
    expect(parseStatedRooms('1. sal med adgang til 2 værelser.')).toBeNull()
  })
})
