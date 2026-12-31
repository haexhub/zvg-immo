import { describe, expect, it } from 'vitest'
import type { Auction, AuctionExtraction } from '~/types/auction'
import { applyAppraisalValue } from './list-price-market-value'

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
    applyAppraisalValue(a, extraction(250000))
    expect(a).toMatchObject({ marketValue: 250000, marketValueEur: 250000 })
  })

  it('keeps the currency of the price when there is no appraisal', () => {
    const a = auction('RON')
    applyAppraisalValue(a, extraction(null))
    expect(a).toMatchObject({ marketValue: null, currency: 'RON' })
  })
})
