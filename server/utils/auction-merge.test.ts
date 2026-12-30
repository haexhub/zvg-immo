import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { mergeStoredAuction } from './auction-merge'
import { auctionDetailsValues } from './auction-details-read'

function auction(overrides: Partial<Auction> = {}): Auction {
  return {
    platform: 'test', country: 'de', region: 'be', externalId: '42', caseNumber: '1 K 1/26',
    authority: 'AG Test', title: 'Haus', address: null, marketValueEur: null,
    marketValueText: null, auctionDateIso: null, auctionDateText: null, cancelled: false,
    sourceUpdatedIso: null, pdfUrl: null, pdfUrlUpstream: null, detailUrl: null,
    detailUrlUpstream: null, attachments: [], description: null, photoCount: 0,
    thumbnailUrl: null, ...overrides,
  }
}

describe('mergeStoredAuction', () => {
  it('preserves detail-only fields during a list crawl', () => {
    const previous = auction({
      description: 'Ausführliche Beschreibung', detailFetchedAt: '2026-08-01T10:00:00.000Z',
      sourceLivingAreaSqm: 120, photoUrls: ['one.jpg', 'two.jpg'], lat: 52.5, lng: 13.4,
    })
    const merged = mergeStoredAuction(auction(), previous)
    expect(merged.description).toBe(previous.description)
    expect(merged.sourceLivingAreaSqm).toBe(120)
    expect(merged.photoCount).toBe(2)
    expect([merged.lat, merged.lng]).toEqual([52.5, 13.4])
  })

  it('keeps an enriched court when the list crawl leaves authority empty', () => {
    const merged = mergeStoredAuction(auction({ authority: '' }), auction({ authority: 'Sąd Rejonowy w Zgorzelcu' }))
    expect(merged.authority).toBe('Sąd Rejonowy w Zgorzelcu')
  })

  it('does not restore mutable current bids', () => {
    expect(mergeStoredAuction(auction(), auction({ currentBid: 90_000 })).currentBid).toBeUndefined()
  })

  it('keeps a longer fetched description when the list text is its prefix', () => {
    const previous = auction({
      description: 'Kurzer Text mit zusätzlichen Details',
      detailFetchedAt: '2026-08-01T10:00:00.000Z',
    })

    expect(mergeStoredAuction(auction({ description: 'Kurzer Text' }), previous).description)
      .toBe('Kurzer Text mit zusätzlichen Details')
    expect(previous.description).toBe('Kurzer Text mit zusätzlichen Details')
  })

  it('keeps the new list description before details were fetched', () => {
    const merged = mergeStoredAuction(
      auction({ description: 'Kurzer Text' }),
      auction({ description: 'Kurzer Text mit zusätzlichen Details', detailFetchedAt: null }),
    )

    expect(merged.description).toBe('Kurzer Text')
  })

  it('keeps the fetched detail address and its coordinates over a coarse list address', () => {
    const previous = auction({
      address: 'Musterstr. 5, 28277 Bremen', lat: 53.05, lng: 8.83,
      detailFetchedAt: '2026-08-01T10:00:00.000Z',
    })
    const merged = mergeStoredAuction(auction({ address: '28277 Bremen', lat: 53.03, lng: 8.86 }), previous)

    expect(merged.address).toBe('Musterstr. 5, 28277 Bremen')
    expect([merged.lat, merged.lng]).toEqual([53.05, 8.83])
  })

  it('restores neither the stored address nor its pin when the source withholds the location', () => {
    const previous = auction({
      address: 'Musterstr. 5, 28277 Bremen', lat: 53.05, lng: 8.83,
      detailFetchedAt: '2026-08-01T10:00:00.000Z',
    })
    const merged = mergeStoredAuction(
      auction({ address: null, lat: null, lng: null, coordinatesWithheld: true }),
      previous,
    )

    expect(merged.address).toBeNull()
    expect([merged.lat, merged.lng]).toEqual([null, null])
  })

  it('keeps the list address and coordinates before details were fetched', () => {
    const merged = mergeStoredAuction(
      auction({ address: '28277 Bremen', lat: 53.03, lng: 8.86 }),
      auction({ address: 'Alte Adresse', lat: 53.05, lng: 8.83, detailFetchedAt: null }),
    )

    expect(merged.address).toBe('28277 Bremen')
    expect([merged.lat, merged.lng]).toEqual([53.03, 8.86])
  })
  it('keeps the stored EUR conversion when the same foreign amount could not be converted', () => {
    const previous = auction({ marketValue: 1_000_000, currency: 'SEK', marketValueEur: 87_000 })
    const unconverted = () => auction({ marketValue: 1_000_000, currency: 'SEK', marketValueEur: null })

    expect(mergeStoredAuction(unconverted(), previous).marketValueEur).toBe(87_000)
    expect(mergeStoredAuction(auction({ marketValue: 2_000_000, currency: 'SEK' }), previous).marketValueEur).toBeNull()
  })

  describe('date and title from the detail page', () => {
    const fetched = { detailFetchedAt: '2026-08-01T10:00:00.000Z' }

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-09-01T12:00:00.000Z') })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('keeps an upcoming date the list does not state', () => {
      const previous = auction({ ...fetched, auctionDateIso: '2026-10-01T09:30:00.000Z', auctionDateText: '01.10.2026 09:30 Uhr' })
      expect(mergeStoredAuction(auction(), previous)).toMatchObject({
        auctionDateIso: '2026-10-01T09:30:00.000Z', auctionDateText: '01.10.2026 09:30 Uhr',
      })
    })

    it('keeps the time of day when the list only names the same day', () => {
      const previous = auction({ ...fetched, auctionDateIso: '2026-10-01T15:00:00.000Z' })
      expect(mergeStoredAuction(auction({ auctionDateIso: '2026-10-01' }), previous).auctionDateIso).toBe('2026-10-01T15:00:00.000Z')
    })

    it.each([
      ['a new date in the list', { auctionDateIso: '2026-11-05T10:00:00' }, '2026-10-01T09:30:00.000Z', '2026-11-05T10:00:00'],
      ['a cancelled auction', { cancelled: true }, '2026-10-01T09:30:00.000Z', null],
      ['a past date of an auction still listed', {}, '2026-08-20T09:30:00.000Z', null],
    ])('does not restore the stored date over %s', (_case, listed, stored, expected) => {
      const merged = mergeStoredAuction(auction(listed), auction({ ...fetched, auctionDateIso: stored }))
      expect(merged.auctionDateIso).toBe(expected)
    })

    it('keeps the detail title only where the list title is generic', () => {
      const previous = auction({ ...fetched, title: '3 Bed Semi-Detached House' })
      const listed = (platform: string) => auction({ platform, title: 'Property For Sale' })
      expect(mergeStoredAuction(listed('gb-auctionhouse'), previous).title).toBe('3 Bed Semi-Detached House')
      expect(mergeStoredAuction(listed('test'), previous).title).toBe('Property For Sale')
    })
  })
})

describe('mergeStoredAuction: facts the detail page states better than the list', () => {
  const at = '2027-01-10T10:00:00.000Z'
  const doc = (id: string) => ({ kind: 'other' as const, label: id, filename: id, sizeBytes: null, fileId: id, proxyUrl: `https://x.test/${id}` })

  it('keeps corrected areas, including ones the detail page ruled out', () => {
    const merged = mergeStoredAuction(
      auction({ platform: 'bg-bcpea', sourceLivingAreaSqm: 400 }),
      auction({ platform: 'bg-bcpea', sourceLandAreaSqm: 400, sourceLivingAreaSqm: null, detailFetchedAt: at }),
    )
    expect([merged.sourceLivingAreaSqm, merged.sourceLandAreaSqm]).toEqual([null, 400])

    const share = mergeStoredAuction(
      auction({ platform: 'lv-eizsoles', sourceLivingAreaSqm: 80, sourceRooms: 3 }),
      auction({ platform: 'lv-eizsoles', detailFetchedAt: at }),
    )
    expect([share.sourceLivingAreaSqm, share.sourceRooms]).toEqual([null, null])
  })

  it('takes the list areas while the stored detail predates the current parser', () => {
    const merged = mergeStoredAuction(
      auction({ platform: 'bg-bcpea', sourceLivingAreaSqm: 80 }),
      auction({ platform: 'bg-bcpea', detailFetchedAt: '2026-01-01T00:00:00.000Z' }),
    )
    expect(merged.sourceLivingAreaSqm).toBe(80)
  })

  it('keeps the lowest admissible offer of the same agi sale only', () => {
    const stored = auction({ platform: 'agi', startingBid: 75_000, auctionDateIso: '2027-02-01T10:00:00', detailFetchedAt: at })
    const listed = (auctionDateIso: string) => auction({ platform: 'agi', startingBid: 100_000, auctionDateIso })
    expect(mergeStoredAuction(listed('2027-02-01T10:00:00'), stored).startingBid).toBe(75_000)
    expect(mergeStoredAuction(listed('2027-05-01T10:00:00'), stored).startingBid).toBe(100_000)
  })

  it('keeps an appraisal over the repeated hu starting price, but follows a changed starting price', () => {
    const listed = () => auction({ platform: 'hu-mnv', marketValue: 900, startingBid: 900, currency: 'HUF' })
    const stored = (marketValue: number) =>
      auction({ platform: 'hu-mnv', marketValue, startingBid: 1000, currency: 'HUF', detailFetchedAt: at })
    expect(mergeStoredAuction(listed(), stored(5000)).marketValue).toBe(5000)
    expect(mergeStoredAuction(listed(), stored(1000)).marketValue).toBe(900)
  })

  it('adds the stored detail documents to the ones the us list shares', () => {
    const merged = mergeStoredAuction(
      auction({ platform: 'us-bid4assets', attachments: [doc('terms')] }),
      auction({ platform: 'us-bid4assets', attachments: [doc('terms'), doc('appraisal')], pdfUrl: 'https://x.test/appraisal', detailFetchedAt: at }),
    )
    expect(merged.attachments.map((a) => a.fileId)).toEqual(['terms', 'appraisal'])
    expect(merged.pdfUrl).toBe('https://x.test/appraisal')
  })

  it('keeps the ba title and the si description', () => {
    expect(mergeStoredAuction(
      auction({ platform: 'ba-pravosudje', title: 'Nekretnina' }),
      auction({ platform: 'ba-pravosudje', title: 'Stan', detailFetchedAt: at }),
    ).title).toBe('Stan')
    expect(mergeStoredAuction(
      auction({ platform: 'si-sodnedrazbe', description: 'kurz' }),
      auction({ platform: 'si-sodnedrazbe', description: 'Lang und anders', detailFetchedAt: at }),
    ).description).toBe('Lang und anders')
  })
})

describe('official valuation', () => {
  const stored = () => auction({
    platform: 'is-syslumenn', country: 'is', marketValue: 63_450_000, currency: 'ISK',
    marketValueEur: 467_920, marketValueText: '63.450.000 ISK',
  })

  it('drops the stored price once the source rejects it', () => {
    const next = mergeStoredAuction(auction({ platform: 'is-syslumenn', country: 'is', marketValue: null }), stored())

    expect(next).toMatchObject({ marketValue: null, marketValueEur: null, marketValueText: null })
  })

  it('keeps the stored price while the source says nothing', () => {
    const next = mergeStoredAuction(auction({ platform: 'is-syslumenn', country: 'is' }), stored())

    expect(next).toMatchObject({ marketValue: 63_450_000, currency: 'ISK', marketValueEur: 467_920 })
  })

  it('takes no price text from the extraction', () => {
    const extraction = { marketValueText: '12.900.000 ISK' } as never

    expect(auctionDetailsValues(auction({ platform: 'is-syslumenn' }), extraction).market_value_text).toBeNull()
  })
})
