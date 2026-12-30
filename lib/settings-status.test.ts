import { describe, expect, it } from 'vitest'
import {
  countrySelectionQuery, countryStages, EMPTY_COUNTS, mostUrgentBucket, osmCounts, parseCountrySelection, runLimit, stageBuckets, statusShare, sumCounts,
} from './settings-status'

const counts = (done: number, open: number, error: number, pending = 0) => ({ done, open, error, pending, total: done + open + error + pending })

describe('status counts', () => {
  it('turns counts into shares and survives a country without auctions', () => {
    expect(statusShare(counts(50, 25, 25), 'error')).toBe(25)
    expect(statusShare(EMPTY_COUNTS, 'done')).toBe(0)
  })

  it('adds up countries without changing the inputs', () => {
    expect(sumCounts([counts(1, 2, 3), counts(4, 0, 0, 1)])).toEqual(counts(5, 2, 3, 1))
    expect(EMPTY_COUNTS.total).toBe(0)
  })

  it('maps the OSM status to the shared shape', () => {
    expect(osmCounts({ code: 'de', hasData: true, requestedAt: null, auctionTotal: 6, attachedAuctions: 3, openAuctions: 3 }))
      .toEqual(counts(3, 3, 0))
    expect(osmCounts(undefined)).toEqual(EMPTY_COUNTS)
  })

  it('names the limit of one run only where the server has one', () => {
    expect(runLimit('llm', 'open', 20)).toBe(20)
    expect(runLimit('llm', 'error', 20)).toBeNull()
    expect(runLimit('crawl', 'open', 20)).toBeNull()
    expect(runLimit('osm', 'open', 20)).toBe(40)
    expect(runLimit('translation', 'error', 20)).toBe(100)
  })

  it('opens failures before open work before finished auctions', () => {
    expect(mostUrgentBucket(counts(10, 5, 1))).toBe('error')
    expect(mostUrgentBucket(counts(10, 5, 0, 3))).toBe('open')
    expect(mostUrgentBucket(counts(10, 0, 0, 3))).toBe('pending')
    expect(mostUrgentBucket(EMPTY_COUNTS)).toBe('done')
  })
})

describe('country selection', () => {
  it('offers translation only for languages the source is not written in', () => {
    expect(countryStages('de').filter((item) => item.stage === 'translation').map((item) => item.lang)).toEqual(['en'])
    expect(countryStages('bg').filter((item) => item.stage === 'translation')).toHaveLength(2)
  })

  it('has no failure state for OSM data: a country without it is open work', () => {
    expect(stageBuckets('osm')).toEqual(['open', 'done'])
  })

  it('round-trips through the address', () => {
    const selection = { stage: 'translation', lang: 'de', bucket: 'open' } as const
    expect(parseCountrySelection(countrySelectionQuery(selection), 'bg')).toEqual(selection)
  })

  it('ignores a state the step does not have', () => {
    expect(parseCountrySelection({ stage: 'osm', status: 'pending' }, 'bg')).toEqual({ stage: 'osm', bucket: null })
  })

  it('falls back on unknown or missing values', () => {
    expect(parseCountrySelection({ stage: 'nope', status: 'nope' }, 'bg')).toEqual({ stage: 'crawl', bucket: null })
    expect(parseCountrySelection({ stage: 'translation', lang: 'de' }, 'de')).toEqual({ stage: 'translation', lang: 'en', bucket: null })
    expect(parseCountrySelection({ stage: ['llm', 'osm'] }, 'bg')).toEqual({ stage: 'crawl', bucket: null })
  })
})
