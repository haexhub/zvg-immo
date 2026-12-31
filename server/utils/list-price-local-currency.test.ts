import { describe, expect, it } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import { applyAppraisalValue, sanitizeStoredMarketValue } from './list-price-market-value'

const auction = (currency: string) => ({ platform: 'ro-repes', startingBid: 250000, currency, marketValue: null, marketValueEur: null }) as Auction
const extraction = (value?: number | null) => ({ marketValueEur: value, marketValueText: value ? `${value} RON` : null }) as AuctionExtraction

describe('applyAppraisalValue for a platform with local currency', () => {
  it('stores the appraisal in the currency of the listing, leaving euros to be converted', () => {
    const a = auction('RON')
    expect(applyAppraisalValue(a, extraction(333000))).toBe(true)
    expect(a).toMatchObject({ marketValue: 333000, currency: 'RON', marketValueEur: null, marketValueText: '333000 RON' })
  })

  it('keeps an appraisal equal to the opening price, the rule of a first auction', () => {
    const a = auction('EUR')
    applyAppraisalValue(a, { marketValueEur: 250000, marketValueText: '250.000 EUR' } as AuctionExtraction)
    expect(a).toMatchObject({ marketValue: 250000, marketValueEur: 250000 })
  })

  it('keeps the currency of the price when there is no appraisal', () => {
    const a = auction('RON')
    applyAppraisalValue(a, extraction(null))
    expect(a).toMatchObject({ marketValue: null, currency: 'RON' })
  })

  it('survives a re-crawl: the stored amount goes back to the extraction', () => {
    const stored = { ...auction('RON'), marketValue: 333000, marketValueEur: 65000 } as Auction
    const fromDatabase = { llmAnalyzedAt: '2026-12-31T00:00:00Z', marketValueText: '333000 RON' } as AuctionExtraction
    sanitizeStoredMarketValue(stored, fromDatabase)

    const listed = auction('RON')
    applyAppraisalValue(listed, fromDatabase)

    expect(listed.marketValue).toBe(333000)
  })

  it('keeps the euro amount of an unchanged value', () => {
    const a = { ...auction('RON'), marketValue: 333000, marketValueEur: 65000 } as Auction
    applyAppraisalValue(a, extraction(333000))
    expect(a.marketValueEur).toBe(65000)
  })

  it.each([
    ['EUR', '1.200.000 lei'],
    ['RON', '50.000 EUR'],
  ])('discards an amount in another currency than the %s listing', (currency, text) => {
    const a = auction(currency)
    applyAppraisalValue(a, { marketValueEur: 50000, marketValueText: text } as AuctionExtraction)
    expect(a.marketValue).toBeNull()
  })
})
