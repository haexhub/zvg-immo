import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllListings, mapPin, type Pin } from './list'

const PIN: Pin = {
  title: '1971 Muskoka Rd 169 (Vacant 1 Acre), Torrance',
  url: 'https://www.ontariotaxsales.ca/property/gravenhurst-2027-01-20-25-024/',
  muni: 'Gravenhurst',
  lat: 44.98,
  lng: -79.46,
  tender: 5407.48,
  assessed: '$10,700.00',
  closes_ts: 1800403200,
  muni_ref: 'Gravenhurst 2027-01-20 25-024',
  image: 'https://www.ontariotaxsales.ca/wp-content/uploads/MAGT25-024P.jpg',
  image_count: 3,
  locked: 0,
}

describe('mapPin', () => {
  it('maps an open listing', () => {
    const a = mapPin(PIN, 'ca-ontariotaxsales')
    expect(a).toMatchObject({
      externalId: 'gravenhurst-2027-01-20-25-024',
      caseNumber: '25-024',
      address: '1971 Muskoka Rd 169, Torrance',
      marketValue: 10700,
      startingBid: 5407,
      auctionDateIso: '2027-01-20',
      sourceLandAreaSqm: 4047,
      photoCount: 3,
      cancelled: false,
    })
  })

  it('takes neither the teaser image nor the masked value of a members-only listing', () => {
    const a = mapPin({
      ...PIN,
      title: 'TAX SALE CANCELLED BY THE MUNICIPALITY - Point Rd, Magnetawan',
      assessed: '••••',
      image: 'https://www.ontariotaxsales.ca/wp-content/uploads/ots-blur/a776.jpg',
      locked: 1,
    }, 'ca-ontariotaxsales')
    expect(a).toMatchObject({ title: 'Point Rd, Magnetawan', cancelled: true, marketValue: null, thumbnailUrl: null, photoCount: 0 })
  })
})

describe('fetchAllListings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('follows has_more and reports the run complete', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      Response.json({ pins: [PIN], total: 2, has_more: url.endsWith('offset=0') }),
    ))
    const r = await fetchAllListings('ca-ontariotaxsales')
    expect([r.auctions.length, r.complete]).toEqual([2, true])
  })

  it('fails instead of reporting an empty crawl', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ pins: [], total: 0 })))
    await expect(fetchAllListings('ca-ontariotaxsales')).rejects.toThrow('no upcoming sales')
  })
})
