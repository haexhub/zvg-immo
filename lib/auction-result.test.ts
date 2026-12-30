import { describe, expect, it } from 'vitest'
import { resultLabelKey, surchargePercent } from './auction-result'

describe('resultLabelKey', () => {
  it('names the outcome', () => {
    expect(resultLabelKey('no_bid', false)).toBe('objektDetail.result.no_bid')
  })

  it('says rent where the amount is a rent', () => {
    expect(resultLabelKey('awarded', true)).toBe('objektDetail.result.awardedRental')
    expect(resultLabelKey('bid_not_sold', true)).toBe('objektDetail.result.bid_not_soldRental')
    expect(resultLabelKey('cancelled', true)).toBe('objektDetail.result.cancelled')
  })
})

describe('surchargePercent', () => {
  it('compares the price with the starting bid', () => {
    expect(surchargePercent(150, 100, false)).toBe(50)
    expect(surchargePercent(80, 100, false)).toBeCloseTo(-20)
  })

  it('has nothing to compare without both amounts', () => {
    expect(surchargePercent(null, 100, false)).toBeNull()
    expect(surchargePercent(150, null, false)).toBeNull()
    expect(surchargePercent(150, 0, false)).toBeNull()
    expect(surchargePercent(0, 100, false)).toBeNull()
  })

  it('does not compare a rent with its starting price', () => {
    expect(surchargePercent(150, 100, true)).toBeNull()
  })
})
