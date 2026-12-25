import { describe, expect, it } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import { applyAppraisalValue, sanitizeStoredMarketValue } from './list-price-market-value'

const auction = (over: Partial<Auction> = {}) => ({
  platform: 'bg-bcpea', startingBid: 460.8, marketValue: 460.8, marketValueEur: 460.8,
  currency: 'EUR', marketValueText: '461 €', ...over,
}) as Auction
const extraction = (over: Partial<AuctionExtraction> = {}) =>
  ({ llmAnalyzedAt: '2026-12-13T00:00:00Z', ...over }) as AuctionExtraction

describe('sanitizeStoredMarketValue', () => {
  it('drops a stored starting price and its list text', () => {
    const a = auction()
    const e = extraction({ marketValueText: '461 €' })
    sanitizeStoredMarketValue(a, e)
    expect(a).toMatchObject({ marketValue: null, marketValueEur: null, currency: null, marketValueText: null })
    expect(e).toMatchObject({ marketValueEur: null, marketValueText: null })
  })

  it('keeps an appraisal text while dropping the starting price number', () => {
    const a = auction({ marketValueText: '58 591,50 €' })
    sanitizeStoredMarketValue(a, extraction({ marketValueText: '58 591,50 €' }))
    expect(a).toMatchObject({ marketValueEur: null, marketValueText: '58 591,50 €' })
  })

  it('hands a stored appraisal value back to the extraction', () => {
    const e = extraction()
    sanitizeStoredMarketValue(auction({ marketValueEur: 58591.5, marketValue: null, currency: null }), e)
    expect(e.marketValueEur).toBe(58591.5)
  })

  it('leaves other platforms alone', () => {
    const a = auction({ platform: 'zvg-portal' })
    sanitizeStoredMarketValue(a, null)
    expect(a.marketValueEur).toBe(460.8)
  })
})

describe('applyAppraisalValue', () => {
  const empty = () => auction({ marketValue: null, marketValueEur: null, currency: null, marketValueText: null })

  it('takes the appraisal value, and removes it when the appraisal has none', () => {
    const a = empty()
    applyAppraisalValue(a, extraction({ marketValueEur: 576, marketValueText: '576 €' }))
    expect(a).toMatchObject({ marketValue: 576, marketValueEur: 576, currency: 'EUR', marketValueText: '576 €' })
    applyAppraisalValue(a, extraction({ marketValueEur: null, marketValueText: null }))
    expect(a).toMatchObject({ marketValue: null, marketValueEur: null, currency: null, marketValueText: null })
  })

  it('converts leva and rejects the starting price', () => {
    const a = empty()
    applyAppraisalValue(a, extraction({ marketValueEur: 1955.83, marketValueText: '1955,83 лв.' }))
    expect(a.marketValueEur).toBe(1000)
    applyAppraisalValue(a, extraction({ marketValueEur: 460.8, marketValueText: '460,80 EUR' }))
    expect(a.marketValueEur).toBeNull()
  })

  it('converts a leva appraisal only once across a store and re-read', () => {
    const a = empty()
    const e = extraction({ marketValueEur: 1955.83, marketValueText: '1 955,83 лева' })
    applyAppraisalValue(a, e)
    sanitizeStoredMarketValue(a, e)
    applyAppraisalValue(a, e)
    expect(a.marketValueEur).toBe(1000)
  })

  it('keeps a value the model already converted from leva', () => {
    const a = empty()
    applyAppraisalValue(a, extraction({ marketValueEur: 1000, marketValueText: '1.955,83 лв.' }))
    expect(a.marketValueEur).toBe(1000)
  })

  it('converts a leva total the text only states in parts', () => {
    const a = empty()
    const e = extraction({ marketValueEur: 86000, marketValueText: '78.000 + 8.000 BGN' })
    applyAppraisalValue(a, e)
    expect(a.marketValueEur).toBe(43971.1)
    sanitizeStoredMarketValue(a, e)
    applyAppraisalValue(a, e)
    expect(a.marketValueEur).toBe(43971.1)
  })
})
