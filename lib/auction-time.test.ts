import { describe, expect, it } from 'vitest'
import { listRegisteredCountries } from '~/server/crawlers/registry'
import { AUCTION_TIME_ZONES, auctionInstant, formatAuctionDate, formatAuctionDay, toAuctionWallClock } from './auction-time'

describe('toAuctionWallClock', () => {
  it('turns a true instant into the clock time of the place, in summer and winter', () => {
    expect(toAuctionWallClock('2026-09-17T06:00:00Z', 'bg')).toBe('2026-09-17T09:00:00')
    expect(toAuctionWallClock('2026-12-17T06:00:00.000Z', 'be')).toBe('2026-12-17T07:00:00')
    expect(toAuctionWallClock('2026-09-17T14:00:00+02:00', 'fr')).toBe('2026-09-17T14:00:00')
  })

  it('leaves a time without an offset and an empty value alone', () => {
    expect(toAuctionWallClock('2026-09-17T14:00:00', 'fr')).toBe('2026-09-17T14:00:00')
    expect(toAuctionWallClock('2026-09-17', 'fr')).toBe('2026-09-17')
    expect(toAuctionWallClock(null, 'fr')).toBeNull()
  })
})

describe('auctionInstant', () => {
  it('is the inverse, also right after a clock change', () => {
    expect(auctionInstant('2026-09-17T09:00:00.000Z', 'bg')?.toISOString()).toBe('2026-09-17T06:00:00.000Z')
    expect(auctionInstant('2026-03-29T03:30:00.000Z', 'de')?.toISOString()).toBe('2026-03-29T01:30:00.000Z')
    expect(auctionInstant('2026-09-17T09:00:00.000Z', 'us')).toBeNull()
  })
})

describe('formatAuctionDate', () => {
  it('shows the stored clock time in whatever zone the viewer is', () => {
    expect(formatAuctionDate('2026-09-17T09:00:00.000Z', null, 'de-DE')).toBe('Donnerstag, 17. September 2026 um 09:00')
  })

  it('shows no time when the portal gave none', () => {
    expect(formatAuctionDate('2026-09-17T00:00:00.000Z', null, 'de-DE')).toBe('Donnerstag, 17. September 2026')
    expect(formatAuctionDate('2026-09-17T00:00:00.000Z', null, 'de-DE', 'short')).toBe('Do., 17. Sept.')
  })
})

it('knows the zone of every country with a crawler except us', () => {
  const countries = listRegisteredCountries().map(({ code }) => code)
  expect(countries.filter((code) => !AUCTION_TIME_ZONES[code])).toEqual(['us'])
})

describe('formatAuctionDay', () => {
  it('keeps the day of the auction place, whatever the time', () => {
    expect(formatAuctionDay('2027-01-18T23:30:00.000Z', 'de-DE')).toBe('18. Jan. 2027')
    expect(formatAuctionDay('2027-01-18T00:00:00.000Z', 'de-DE')).toBe('18. Jan. 2027')
  })
})
